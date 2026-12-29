import { describe, expect, it } from 'vitest'
import { chosenDocument } from './chosenDocument'
import type { ShownFile } from './DocumentView'
import { maxShownBytes } from './previewKind'
import { howViewed, noted, nothingViewed, partsOf, readableWidth, whatIsLeft, type Noted, type Viewing } from './viewed'

const document = (key: string, change: Partial<ShownFile> = {}): ShownFile => ({ key, name: `${key}.pdf`, size: 1000, read: async () => new Blob(), ...change })
const drawn = (pages = 1): Noted => ({ is: 'drawn', pages })
const seen = (page = 0): Noted => ({ is: 'seen', page })
const notWhole: Noted = { is: 'not whole', why: 'It has files attached inside.' }
const downloaded: Noted = { is: 'downloaded' }
const after = (...what: [string, Noted][]) => what.reduce((viewing, [key, one]) => noted(viewing, key, one), nothingViewed)
const of = (key: string, ...what: Noted[]) => what.map((one): [string, Noted] => [key, one])
const wordsOf = (...given: Parameters<typeof whatIsLeft>) => whatIsLeft(...given)?.words

describe('a document that is viewed', () => {
  it.each<[string, Partial<ShownFile>]>([
    ['a PDF of one page', {}],
    ['a picture', { name: 'boat.png' }],
    ['a text', { name: 'terms.txt' }],
  ])('was seen: %s. Downloading it is not enough', (_, change) => {
    const file = document('a', change)

    expect(howViewed(file, nothingViewed)).toBe('to view')
    expect(howViewed(file, after(...of('a', drawn())))).toBe('to view')
    expect(howViewed(file, after(...of('a', downloaded, drawn())))).toBe('to view')
    expect(howViewed(file, after(...of('a', drawn()), ...of('b', drawn(), seen())))).toBe('to view')
    expect(howViewed(file, after(...of('a', drawn(), seen())))).toBe('viewed')
  })

  it('is one of which every page was seen, in any order, and not the last one only', () => {
    const file = document('a')

    expect(howViewed(file, after(...of('a', drawn(3), seen(2))))).toBe('to view')
    expect(howViewed(file, after(...of('a', drawn(3), seen(2), seen(0))))).toBe('to view')
    expect(howViewed(file, after(...of('a', drawn(3), seen(2), seen(0), seen(1))))).toBe('viewed')
    expect(howViewed(file, after(...of('a', drawn(0)))), 'one without pages').toBe('to view')
  })

  it('stays viewed when the reader goes to another and comes back to it', () => {
    expect(howViewed(document('a'), after(...of('a', drawn(2), seen(0), drawn(2), seen(1), drawn(2))))).toBe('viewed')
  })

  it.each<[string, Partial<ShownFile>, Viewing]>([
    ['of a type that is not shown', { name: 'a.docx' }, nothingViewed],
    ['too large to be shown', { size: maxShownBytes + 1 }, nothingViewed],
    ['of which not all can be shown', {}, after(...of('a', notWhole))],
  ])('was downloaded, when it cannot be shown whole: one %s', (_, change, before) => {
    const file = document('a', change)

    expect(howViewed(file, before)).toBe('to download')
    expect(howViewed(file, noted(noted(before, 'a', drawn()), 'a', seen())), 'all of what is drawn is not all of it').toBe('to download')
    expect(howViewed(file, noted(before, 'a', downloaded))).toBe('viewed')
  })

  it('counts as downloaded also when it came out later that not all of it is shown', () => {
    expect(howViewed(document('a'), after(...of('a', downloaded, notWhole)))).toBe('viewed')
  })

  it('has every reason why not all of it is shown, each once', () => {
    const layers: Noted = { is: 'not whole', why: 'It has layers that are switched off.' }

    expect(after(...of('a', notWhole, layers, notWhole)).notWhole.get('a')).toEqual(['It has files attached inside.', 'It has layers that are switched off.'])
  })

  it.each<[string, Partial<ShownFile>]>([
    ['is not the one the contract names', { isAnother: true }],
    ['did not come', { read: undefined }],
  ])('is never one that %s', (_, change) => {
    const all = after(...of('a', drawn(), seen(), notWhole, downloaded))

    expect(howViewed(document('a', change), all)).toBe('to view')
    expect(whatIsLeft([document('a', change)], all, 0)).toBeDefined()
  })
})

describe('what is left before somebody can sign', () => {
  const files = [document('a'), document('b', { name: 'b.zip' }), document('c')]

  it('is said in words, with the next one to go to: nothing viewed, some, all', () => {
    expect(whatIsLeft(files, nothingViewed, 0)).toEqual({ words: 'View 3 more documents to sign', next: 1 })
    expect(whatIsLeft(files, after(...of('a', drawn(), seen())), 0)).toEqual({ words: 'View 2 more documents to sign', next: 1 })
    expect(whatIsLeft(files, after(...of('a', drawn(), seen()), ...of('b', downloaded)), 1)).toEqual({ words: 'View 1 more document to sign', next: 2 })
    expect(whatIsLeft(files, after(...of('a', drawn(), seen()), ...of('b', downloaded), ...of('c', drawn(), seen())), 2)).toBeUndefined()
  })

  it('is the pages of the document on the screen first, and leads to the first that was not seen', () => {
    const some = after(...of('a', drawn(6), seen(0), seen(5)))

    expect(whatIsLeft(files, some, 0)).toEqual({ words: 'View 4 more pages to sign', next: 0, page: 1 })
    expect(whatIsLeft(files, [1, 2, 3].reduce((all, page) => noted(all, 'a', seen(page)), some), 0)).toEqual({ words: 'View 1 more page to sign', next: 0, page: 4 })
    expect(wordsOf(files, some, 2), 'from another document').toBe('View 3 more documents to sign')
    expect(wordsOf(files, noted(some, 'a', notWhole), 0), 'when it has to be downloaded').toBe('View 3 more documents to sign')
  })

  it('is the rest of a text or a picture on the screen before the next document', () => {
    expect(whatIsLeft([document('a', { name: 'terms.txt' }), ...files.slice(1)], after(...of('a', drawn())), 0)).toEqual({ words: 'View it to the end to sign', next: 0, page: 0 })
  })

  it('goes round to those before', () => {
    expect(whatIsLeft(files, after(...of('c', drawn(), seen())), 2)?.next).toBe(0)
    expect(whatIsLeft(files, after(...of('b', downloaded), ...of('c', drawn(), seen())), 2)?.next).toBe(0)
  })

  it('is what to do with the one on the screen, when that is the last', () => {
    expect(whatIsLeft(files, after(...of('a', drawn(), seen()), ...of('b', downloaded), ...of('c', drawn())), 2)).toEqual({ words: 'View it to the end to sign', next: 2, page: 0 })
    expect(wordsOf(files, after(...of('a', drawn(), seen()), ...of('c', drawn(), seen())), 1)).toBe('Download it to sign')
    expect(wordsOf([document('a')], nothingViewed, 0)).toBe('View it to the end to sign')
  })
})

describe('a document that is too wide for the screen', () => {
  const asWide = (canBeRead: boolean): Noted => ({ is: 'as wide', canBeRead })

  it('has to be downloaded, whatever was seen of it, and not any more when the phone is turned', () => {
    const file = document('a')
    const before = after(...of('a', drawn(), seen(), asWide(true)))
    expect(howViewed(file, before)).toBe('viewed')
    expect(noted(before, 'a', asWide(true)), 'the same again changes nothing').toBe(before)

    const narrow = noted(before, 'a', asWide(false))
    expect(howViewed(file, narrow)).toBe('to download')
    expect(narrow.notWhole.get('a')).toEqual(['It is too large to be read on this screen.'])
    expect(noted(narrow, 'a', asWide(false))).toBe(narrow)
    expect(howViewed(file, noted(narrow, 'a', asWide(true)))).toBe('viewed')
    expect(noted(noted(narrow, 'a', notWhole), 'a', asWide(true)).notWhole.get('a')).toEqual(['It has files attached inside.'])
  })

  // The width of the place it is in, in the browser's pixels: 390 is a phone, of 3 pixels for one, and 936 a small laptop
  it.each<[string, number, number, boolean]>([
    ['an A4 page on a phone', readableWidth.page(595), 390, true],
    ['an A4 page on its side on a phone', readableWidth.page(842), 390, false],
    ['that, when the phone is turned', readableWidth.page(842), 844, true],
    ['a drawing of two metres on a laptop', readableWidth.page(5669), 936, false],
    ['a photo of 12 million pixels on a phone', readableWidth.picture(4032, 3), 390, true],
    ['a photo of 12 million pixels on a laptop', readableWidth.picture(4032, 1), 936, true],
    ['a screenshot of a large screen on a laptop', readableWidth.picture(3840, 1), 936, true],
    ['a strip of 20,000 pixels wide on a laptop', readableWidth.picture(20_000, 1), 936, false],
  ])('is not %s, or is', (_, wide, screen, canBeRead) => {
    expect(screen >= wide).toBe(canBeRead)
  })

  it('has parts by its height on the screen, one at least for every 200 pixels, and the last is its end', () => {
    expect(partsOf(100)).toEqual([0.5, 1])
    expect(partsOf(1100)).toHaveLength(6)
    expect(partsOf(100_000).length).toBe(500)
    expect(partsOf(100_000).at(-1)).toBe(1)
  })
})

describe('a file chosen on this device', () => {
  it('is the same document each time it is asked for, and another file of its name is another', () => {
    const [file, other] = [new File(['a'], 'a.txt'), new File(['a'], 'a.txt')]

    expect(chosenDocument(file).key).toBe(chosenDocument(file).key)
    expect(chosenDocument(other).key).not.toBe(chosenDocument(file).key)
  })
})
