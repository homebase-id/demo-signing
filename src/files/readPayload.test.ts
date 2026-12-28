import { concatBytes } from '@noble/hashes/utils.js'
import { describe, expect, it } from 'vitest'
import { pieceLength } from './encryptPayload'
import { readPlainPieces } from './readPayload'
import { bytesOfLength, print, storedLengthOf } from './testSupport'

describe('reading the plain bytes of a payload', () => {
  // As js-lib's ranged read: plain bytes, which end where the content does
  const readInRanges = async (plain: Uint8Array) => {
    const asked: [number, number][] = []
    const pieces: Uint8Array[] = []
    await readPlainPieces(
      storedLengthOf(plain.length),
      async (start, end) => {
        asked.push([start, end])
        return plain.slice(start, end)
      },
      (piece) => pieces.push(piece),
    )
    return { asked, pieces }
  }

  // Nothing, the server's test length, a piece less its padding, a piece to the byte, and pieces with a rest
  it.each([0, 1025, pieceLength - 16, pieceLength - 1, pieceLength, 2 * pieceLength + 1025])('gives the %i plain bytes exactly', async (length) => {
    const plain = bytesOfLength(length)

    const { pieces } = await readInRanges(plain)

    expect(print(concatBytes(...pieces))).toBe(print(plain))
  })

  it('asks in ranges of a piece at most, in order, up to the length of the stored bytes', async () => {
    const { asked, pieces } = await readInRanges(bytesOfLength(2 * pieceLength + 1025))

    expect(asked).toEqual([
      [0, pieceLength],
      [pieceLength, 2 * pieceLength],
      [2 * pieceLength, 2 * pieceLength + 1040],
    ])
    expect(pieces.map((piece) => piece.length), 'the last range comes without the padding').toEqual([pieceLength, pieceLength, 1025])
  })

  it('asks once more for a piece that is only padding, when the plain bytes fill their pieces', async () => {
    const { asked, pieces } = await readInRanges(bytesOfLength(pieceLength))

    expect(asked).toEqual([
      [0, pieceLength],
      [pieceLength, pieceLength + 16],
    ])
    expect(pieces.map((piece) => piece.length)).toEqual([pieceLength, 0])
  })

  it('fails when a range before the last comes back shorter than asked for', async () => {
    const read = readPlainPieces(2 * pieceLength, async () => new Uint8Array(16), () => {})

    await expect(read).rejects.toThrow(`Asked for the bytes 0 to ${pieceLength}, got 16 bytes`)
  })

  it('fails when a range cannot be read', async () => {
    const read = readPlainPieces(32, () => Promise.reject(new Error('Could not read the payload')), () => {})

    await expect(read).rejects.toThrow('Could not read the payload')
  })
})
