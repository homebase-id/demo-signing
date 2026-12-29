import { describe, expect, it } from 'vitest'
import { chosenDocument } from './chosenDocument'
import type { ShownFile } from './DocumentView'
import { maxShownBytes } from './previewKind'
import { howViewed, noted, nothingViewed, whatIsLeft, type Viewing } from './viewed'

const document = (key: string, change: Partial<ShownFile> = {}): ShownFile => ({ key, name: `${key}.pdf`, size: 1000, type: 'application/pdf', read: async () => new Blob(), ...change })
const after = (...what: [keyof Viewing, string][]) => what.reduce((viewing, [is, key]) => noted(viewing, is, key), nothingViewed)
const wordsOf = (...given: Parameters<typeof whatIsLeft>) => whatIsLeft(...given)?.words

describe('a document that is viewed', () => {
  it.each<[string, Partial<ShownFile>]>([
    ['a PDF', {}],
    ['a picture', { name: 'boat.png', type: 'image/png' }],
    ['a text', { name: 'terms.txt', type: 'text/plain' }],
  ])('was followed to its end: %s. Downloading it is not enough', (_, change) => {
    const file = document('a', change)

    expect(howViewed(file, nothingViewed)).toBe('to view')
    expect(howViewed(file, after(['downloaded', 'a']))).toBe('to view')
    expect(howViewed(file, after(['ended', 'b']))).toBe('to view')
    expect(howViewed(file, after(['ended', 'a']))).toBe('viewed')
  })

  it.each<[string, Partial<ShownFile>, Viewing]>([
    ['of a type that is not shown', { name: 'a.docx', type: 'application/msword' }, nothingViewed],
    ['too large to be shown', { size: maxShownBytes + 1 }, nothingViewed],
    ['with more pages than are drawn, or one that nobody could read', {}, after(['notWhole', 'a'])],
  ])('was downloaded, when it cannot be shown whole: one %s', (_, change, before) => {
    const file = document('a', change)

    expect(howViewed(file, before)).toBe('to download')
    expect(howViewed(file, noted(before, 'ended', 'a')), 'the end of what is drawn is not its end').toBe('to download')
    expect(howViewed(file, noted(before, 'downloaded', 'a'))).toBe('viewed')
  })

  it('counts as downloaded also when it came out later that not all of it is shown', () => {
    expect(howViewed(document('a'), after(['downloaded', 'a'], ['notWhole', 'a']))).toBe('viewed')
  })

  it.each<[string, Partial<ShownFile>]>([
    ['is not the one the contract names', { isAnother: true }],
    ['did not come', { read: undefined }],
  ])('is never one that %s', (_, change) => {
    const all = after(['ended', 'a'], ['notWhole', 'a'], ['downloaded', 'a'])

    expect(howViewed(document('a', change), all)).toBe('to view')
    expect(whatIsLeft([document('a', change)], all, 0)).toBeDefined()
  })
})

describe('what is left before somebody can sign', () => {
  const files = [document('a'), document('b', { type: 'application/zip' }), document('c')]

  it('is said in words, with the next one to go to: nothing viewed, some, all', () => {
    expect(whatIsLeft(files, nothingViewed, 0)).toEqual({ words: 'View 3 more documents to sign', next: 1 })
    expect(whatIsLeft(files, after(['ended', 'a']), 0)).toEqual({ words: 'View 2 more documents to sign', next: 1 })
    expect(whatIsLeft(files, after(['ended', 'a'], ['downloaded', 'b']), 1)).toEqual({ words: 'View 1 more document to sign', next: 2 })
    expect(whatIsLeft(files, after(['ended', 'a'], ['downloaded', 'b'], ['ended', 'c']), 2)).toBeUndefined()
  })

  it('goes round to those before', () => {
    expect(whatIsLeft(files, after(['ended', 'c']), 2)?.next).toBe(0)
    expect(whatIsLeft(files, after(['downloaded', 'b'], ['ended', 'c']), 2)?.next).toBe(0)
  })

  it('is what to do with the one on the screen, when that is the last', () => {
    expect(whatIsLeft(files, after(['ended', 'a'], ['downloaded', 'b']), 2)).toEqual({ words: 'View it to the end to sign', next: 2 })
    expect(wordsOf(files, after(['ended', 'a'], ['ended', 'c']), 1)).toBe('Download it to sign')
    expect(wordsOf([document('a')], nothingViewed, 0)).toBe('View it to the end to sign')
  })
})

describe('a file chosen on this device', () => {
  it('is the same document each time it is asked for, and another file of its name is another', () => {
    const [file, other] = [new File(['a'], 'a.txt'), new File(['a'], 'a.txt')]

    expect(chosenDocument(file).key).toBe(chosenDocument(file).key)
    expect(chosenDocument(other).key).not.toBe(chosenDocument(file).key)
  })
})
