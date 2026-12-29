import { describe, expect, it } from 'vitest'
import { byLetter, isContractFound, isPersonFound } from './search'

const frodo = 'frodo.dotyou.cloud'
const sam = 'sam.dotyou.cloud'
const names = new Map([[sam, 'Samwise Gamgee']])

describe('a search for a person', () => {
  it.each(['sam.', 'SAM', 'gamgee', '  Gamgee ', ''])('finds by name or domain with %j', (query) => {
    expect(isPersonFound(query, sam, names)).toBe(true)
  })

  it('finds by the domain only, while the name is not known', () => {
    expect(isPersonFound('gamgee', sam, new Map())).toBe(false)
    expect(isPersonFound('merry', sam, names)).toBe(false)
  })
})

describe('a search for a contract', () => {
  const contract = { title: 'The sale of a boat', from: frodo, signers: [sam] }

  it('looks in the title, who it is from and who signs', () => {
    for (const query of ['BOAT', 'frodo', 'sam.dotyou', 'wise']) expect(isContractFound(query, contract, names)).toBe(true)
    expect(isContractFound('merry', contract, names)).toBe(false)
  })
})

describe('people under letters', () => {
  it('are in the order of their domains', () => {
    expect(byLetter([sam, 'merry.dotyou.cloud', 'pippin.dotyou.cloud', 'samantha.example.com'])).toEqual([
      { letter: 'M', odinIds: ['merry.dotyou.cloud'] },
      { letter: 'P', odinIds: ['pippin.dotyou.cloud'] },
      { letter: 'S', odinIds: [sam, 'samantha.example.com'] },
    ])
    expect(byLetter([])).toEqual([])
  })
})
