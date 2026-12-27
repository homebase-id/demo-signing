import { describe, expect, it } from 'vitest'
import { contentFromBytes, contentMatches } from '../envelope'
import { contentInPieces } from './contentInPieces'
import { bytesOfLength } from './testSupport'

const nonce = Uint8Array.from({ length: 32 }, (_, i) => 255 - i)

describe('a content hashed a piece at a time', () => {
  it.each([
    ['in one piece', [1025]],
    ['in pieces', [64, 1, 900, 60]],
    ['with a piece of nothing among them', [0, 1025, 0]],
    ['of nothing', [0]],
  ])('is the entry the format makes of the whole bytes, %s', async (_, cuts) => {
    const bytes = bytesOfLength(cuts.reduce((sum, cut) => sum + cut, 0))
    const pieces = contentInPieces('contract.pdf', nonce)

    let at = 0
    for (const cut of cuts) pieces.add(bytes.subarray(at, (at += cut)))

    expect(pieces.content()).toEqual(await contentFromBytes('contract.pdf', bytes, nonce))
  })

  it('gets a nonce of its own when none is given: 32 bytes, new every time', async () => {
    const bytes = bytesOfLength(100)
    const one = contentInPieces('a.txt')
    const other = contentInPieces('a.txt')
    one.add(bytes)
    other.add(bytes)

    expect(atob(one.content().ContentNonce).length).toBe(32)
    expect(one.content().ContentNonce).not.toBe(other.content().ContentNonce)
    expect(one.content().ContentHash).not.toBe(other.content().ContentHash)
    expect(await contentMatches(one.content(), bytes)).toBe(true)
  })
})
