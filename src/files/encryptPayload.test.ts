import { cbcDecrypt, cbcEncrypt } from '@homebase-id/js-lib/helpers'
import { blake3 } from '@noble/hashes/blake3.js'
import { concatBytes } from '@noble/hashes/utils.js'
import { describe, expect, it } from 'vitest'
import { hex } from '../envelope/testSupport'
import { encryptPayload, pieceLength } from './encryptPayload'
import { lockContentHash } from './payloadHash'
import { blobBytes, bytesOfLength, print } from './testSupport'

const fileKey = Uint8Array.from({ length: 16 }, (_, i) => i)

describe('one pass over a payload', () => {
  it('cuts pieces that are a multiple of an AES block', () => {
    expect(pieceLength % 16).toBe(0)
  })

  // Nothing, less than a block, a block, the server's test length, one piece to the byte, and pieces with a rest
  it.each([0, 5, 16, 1025, pieceLength, pieceLength + 16, 2 * pieceLength + 1025])(
    'gives for %i bytes what AES-CBC gives for the whole of them, with a hash of both',
    async (length) => {
      const plain = bytesOfLength(length)

      const { encrypted, iv, hash } = await encryptPayload(new Blob([plain]), fileKey, 'application/octet-stream')
      const stored = await blobBytes(encrypted)

      expect(iv.length).toBe(16)
      expect(stored.length, 'padded to the next whole block').toBe((Math.floor(length / 16) + 1) * 16)
      expect(print(stored), 'the encrypted bytes').toBe(print(await cbcEncrypt(plain, iv, fileKey)))
      expect(print(await cbcDecrypt(stored, iv, fileKey)), 'opened again').toBe(print(plain))

      expect(hash.algorithm).toBe('blake3')
      expect(hex(hash.storedHash), 'storedHash is over the encrypted bytes').toBe(hex(blake3(stored)))
      expect(hex(hash.contentHash), 'contentHash is the hash of the plain bytes, encrypted with the key of the file').toBe(
        hex(await lockContentHash(blake3(plain), fileKey, iv)),
      )
      expect(hash.contentHash.length).toBe(48)
    },
  )

  it('hands every plain piece on, in order and once, none longer than a piece', async () => {
    const plain = bytesOfLength(2 * pieceLength + 1025)
    const seen: Uint8Array[] = []

    await encryptPayload(new Blob([plain]), fileKey, 'application/octet-stream', (piece) => seen.push(piece.slice()))

    expect(seen.map((piece) => piece.length)).toEqual([pieceLength, pieceLength, 1025])
    expect(print(concatBytes(...seen))).toBe(print(plain))
  })

  it('hands on one piece of nothing for an empty file', async () => {
    const seen: number[] = []

    await encryptPayload(new Blob([]), fileKey, 'application/octet-stream', (piece) => seen.push(piece.length))

    expect(seen).toEqual([0])
  })

  it('makes a new IV for every payload, and sends the bytes as the type it is told', async () => {
    const plain = new Blob([bytesOfLength(100)], { type: 'application/pdf' })

    const one = await encryptPayload(plain, fileKey, 'application/octet-stream')
    const other = await encryptPayload(plain, fileKey, 'application/octet-stream')

    expect(hex(one.iv)).not.toBe(hex(other.iv))
    expect(hex(await blobBytes(one.encrypted))).not.toBe(hex(await blobBytes(other.encrypted)))
    expect(one.encrypted.type, "the file's own type is not sent with its bytes").toBe('application/octet-stream')
  })

  it('fails when the bytes cannot be read', async () => {
    const unreadable = {
      size: 10,
      slice: () => ({ arrayBuffer: () => Promise.reject(new DOMException('The file could not be read', 'NotReadableError')) }),
    } as unknown as Blob

    await expect(encryptPayload(unreadable, fileKey, 'application/octet-stream')).rejects.toThrow('The file could not be read')
  })
})
