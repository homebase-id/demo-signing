import { describe, expect, it } from 'vitest'
import { maxBytesTogether, maxFiles, sizeInWords, whyNotThese } from './chosenFiles'

const MB = 1024 * 1024
const named = (...names: string[]) => names.map((name) => ({ name, size: 10 }))

describe('the files of one contract', () => {
  it('are five at most, 500 MB together', () => {
    expect(maxFiles).toBe(5)
    expect(maxBytesTogether).toBe(500 * MB)
  })

  it.each([1, 2, 5])('can be %i', (count) => {
    const files = Array.from({ length: count }, (_, i) => ({ name: `file ${i}.pdf`, size: 10 }))

    expect(whyNotThese(files)).toBeUndefined()
  })

  it('cannot be six, and the line says so', () => {
    expect(whyNotThese(named('a', 'b', 'c', 'd', 'e', 'f'))).toBe('These are 6 files. One contract takes 5 at most.')
  })

  it('can be 500 MB together, to the byte', () => {
    const files = [
      { name: 'a', size: 300 * MB },
      { name: 'b', size: 200 * MB },
    ]

    expect(whyNotThese(files)).toBeUndefined()
  })

  it('cannot be one byte more than 500 MB together, and the line says so', () => {
    const files = [
      { name: 'a', size: 300 * MB },
      { name: 'b', size: 200 * MB + 1 },
    ]

    expect(whyNotThese(files)).toBe('These files are more than 500 MB together. One contract takes no more.')
  })

  it('cannot have two files with one name, and the line says which name', () => {
    expect(whyNotThese(named('contract.pdf', 'annex.pdf', 'contract.pdf'))).toBe(
      'Two of these files are named contract.pdf. In one contract every file needs a name of its own.',
    )
  })

  it('cannot have two whose names read the same', () => {
    expect(whyNotThese(named('Bl\u00E5.pdf', 'Bla\u030A.pdf'))).toMatch(/^Two of these files are named/)
    expect(whyNotThese(named('the  annex.pdf', 'the annex.pdf '))).toMatch(/^Two of these files are named/)
  })

  it('cannot have a name with a character that cannot be seen, and the line says which', () => {
    expect(whyNotThese(named('annex.pdf', 'lease\u202Efdp.exe'))).toBe(
      'The name of leasefdp.exe holds characters that cannot be seen. Rename the file and choose it again.',
    )
  })

  it('may have names that differ only in the case of a letter', () => {
    expect(whyNotThese(named('Contract.pdf', 'contract.pdf'))).toBeUndefined()
  })

  it('may be an empty file', () => {
    expect(whyNotThese([{ name: 'empty.txt', size: 0 }])).toBeUndefined()
  })
})

describe('a size in words', () => {
  it.each([
    [0, '0 bytes'],
    [1, '1 byte'],
    [1023, '1023 bytes'],
    [1024, '1 kB'],
    [1536, '1.5 kB'],
    [MB - 1, '1023.9 kB'],
    [MB, '1 MB'],
    [20 * MB + MB / 2, '20.5 MB'],
    [500 * MB, '500 MB'],
  ])('%i is %s', (bytes, words) => {
    expect(sizeInWords(bytes)).toBe(words)
  })
})
