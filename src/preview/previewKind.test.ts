import { describe, expect, it } from 'vitest'
import { contentOf, isShownHere, kindOf, maxShownBytes, maxTextBytes } from './previewKind'

const bytes = (start: string) => Uint8Array.from(start, (letter) => letter.charCodeAt(0))
const starts = { pdf: '%PDF-1.7\n', png: '\x89PNG\r\n\x1a\n\0\0', jpeg: '\xff\xd8\xff\xe0\0', zip: 'PK\x03\x04\0', gif: 'GIF89a', rtf: '{\\rtf1 a}' }
const utf8 = (text: string) => new TextEncoder().encode(text)

describe('what a document is drawn as', () => {
  it.each([
    ['contract.pdf', starts.pdf, 'pdf'],
    ['CONTRACT.PDF', starts.pdf, 'pdf'],
    ['scan.png', starts.png, 'picture', 'image/png'],
    ['scan.jpg', starts.jpeg, 'picture', 'image/jpeg'],
    ['scan.jpeg', starts.jpeg, 'picture', 'image/jpeg'],
    ['terms.txt', 'The terms', 'text'],
    ['terms.md', '# The terms', 'text'],
    ['prices.csv', 'boat;1000', 'text'],
    ['empty.txt', '', 'text'],
  ])('is what the ending of its name and its first bytes say together: %s that starts with %j is a %s', (name, start, is, type?: string) => {
    expect(kindOf(name)).toBe(is)
    const content = contentOf(name, bytes(start))
    expect(content.is).toBe(is)
    if ('blob' in content) expect([content.blob.size, content.blob.type]).toEqual([start.length, type ?? ''])
  })

  it.each(['page.html', 'drawing.svg', 'contract.docx', 'pdf', 'contract', 'contract.pdf.exe', 'a.pdf ', 'constructor', 'a.constructor', 'a.', ''])(
    'is nothing for the name %j: it is to be downloaded, and nothing of it is read',
    (name) => {
      expect(kindOf(name)).toBeUndefined()
      expect(isShownHere({ name, size: 1 })).toBe(false)
    },
  )

  // The sender calls a PDF a text, or a text a PDF, and the reader would see something else than who opens the file
  it.each([
    ['terms.txt', starts.pdf, 'a text'],
    ['terms.txt', starts.zip, 'a text'],
    ['terms.md', starts.rtf, 'a text'],
    ['terms.csv', starts.gif, 'a text'],
    ['contract.pdf', 'The terms', 'a PDF'],
    ['contract.pdf', ` ${starts.pdf}`, 'a PDF'],
    ['contract.pdf', '', 'a PDF'],
    ['scan.png', starts.jpeg, 'a PNG picture'],
    ['scan.jpg', '<svg xmlns="http://www.w3.org/2000/svg"/>', 'a JPEG picture'],
  ])('is nothing when the two do not agree: %s that starts with %j', (name, start, called) => {
    expect(contentOf(name, bytes(start))).toEqual({ is: 'not shown', why: `Its name says that it is ${called}, and it holds something else.` })
  })

  it('is nothing for a file that is too large', () => {
    expect([maxShownBytes, maxShownBytes + 1].map((size) => isShownHere({ name: 'a.pdf', size }))).toEqual([true, false])
  })
})

describe('a text that is shown', () => {
  it('is whole when it is small, with a mark of its encoding or without', () => {
    const text = 'Blåbær <b>ikke fet</b> 🥔\r\n\tعقد\n'
    expect(contentOf('a.txt', utf8(text))).toEqual({ is: 'text', text, cut: false })
    expect(contentOf('a.txt', utf8(`\ufeff${text}`))).toEqual({ is: 'text', text, cut: false })
  })

  it('is cut when it is large, also through a letter', () => {
    expect(contentOf('a.txt', new Uint8Array(maxTextBytes + 1).fill(65))).toMatchObject({ is: 'text', cut: true, text: 'A'.repeat(maxTextBytes) })
    expect(contentOf('a.txt', utf8('a' + 'å'.repeat(maxTextBytes / 2)))).toMatchObject({ is: 'text', cut: true, text: 'a' + 'å'.repeat(maxTextBytes / 2 - 1) })
  })

  // An amount in UTF-16 or Latin-1 read as something else, and words behind a character that hides or turns them
  it.each([
    ['is not in UTF-8', bytes('Bel\xf8p: 1000'), 'It is not a text in UTF-8, so it may read differently elsewhere.'],
    ['is in UTF-16', bytes('\xff\xfe1\0'), 'It is not a text in UTF-8, so it may read differently elsewhere.'],
    ['ends inside a letter', utf8('å').subarray(0, 1), 'It is not a text in UTF-8, so it may read differently elsewhere.'],
    ['turns the text around it', utf8('You pay \u202E0001'), 'It holds characters that cannot be seen, or that turn the text around them.'],
    ['has a direction of its own', utf8('a\u2067b\u2069'), 'It holds characters that cannot be seen, or that turn the text around them.'],
    ['goes back over what it says', utf8('You pay 1000\b\b\b'), 'It holds characters that cannot be seen, or that turn the text around them.'],
    ['holds a zero', utf8('a\0b'), 'It holds characters that cannot be seen, or that turn the text around them.'],
  ])('is not one that %s: why is said', (_, given, why) => {
    expect(contentOf('a.txt', given as Uint8Array<ArrayBuffer>)).toEqual({ is: 'not shown', why })
  })
})
