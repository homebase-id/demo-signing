import { hexToBytes } from '@noble/hashes/utils.js'
import { describe, expect, it } from 'vitest'
import { hex } from '../envelope/testSupport'
import { contentHashIv, hashAlgorithm, lockContentHash, newHash, payloadHash } from './payloadHash'


// The test values of docs/payload-hashes.md in odin-core, which the identity server's own tests pin
const input = Uint8Array.from({ length: 1025 }, (_, i) => i % 251)
const blake3OfInput = 'd00278ae47eb27b34faecf67b4fe263f82d5412916c1ffd97c8cb7fb814b8444'
const fileKey = hexToBytes('000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f')
const payloadIv = hexToBytes('3c1f8e5a9b2d47e0a6c4d8f1027b9e35')
const lockedBlake3 = 'fe9fbd96981ea69f6b15430fab88d92acbb1e1d5c28b6d54f86c5d195f678955259f6ef4ccb89d8520416e0e20fc1c3c'

describe("a payload's hash", () => {
  it('is BLAKE3', () => {
    expect(hashAlgorithm).toBe('blake3')
    expect(hex(newHash().update(input).digest())).toBe(blake3OfInput)
  })

  it('is the same however the bytes are cut into pieces', () => {
    const cuts = [0, 1, 64, 65, 1024, 1025]
    const inPieces = newHash()
    cuts.slice(1).forEach((end, i) => inPieces.update(input.subarray(cuts[i], end)))

    expect(hex(inPieces.digest())).toBe(blake3OfInput)
  })

  it('has an IV for the content hash that is the IV of the payload XOR 0xAA in every byte', () => {
    expect(hex(contentHashIv(payloadIv))).toBe('96b524f03187ed4a0c6e725ba8d1349f')
    expect(hex(payloadIv), 'the IV of the payload is left as it is').toBe('3c1f8e5a9b2d47e0a6c4d8f1027b9e35')
  })

  it('carries the hash of the plain bytes encrypted with the key of the file: 48 bytes', async () => {
    const locked = await lockContentHash(hexToBytes(blake3OfInput), fileKey, payloadIv)

    expect(hex(locked)).toBe(lockedBlake3)
    expect(locked.length).toBe(48)
  })

  it('is complete: the algorithm, the hash of the stored bytes as it is, and the locked hash of the plain bytes', async () => {
    const storedHash = new Uint8Array(32).fill(7)

    const hash = await payloadHash(hexToBytes(blake3OfInput), storedHash, fileKey, payloadIv)

    expect(Object.keys(hash).sort()).toEqual(['algorithm', 'contentHash', 'storedHash'])
    expect(hash.algorithm).toBe('blake3')
    expect(hex(hash.storedHash)).toBe(hex(storedHash))
    expect(hex(hash.contentHash)).toBe(lockedBlake3)
  })
})
