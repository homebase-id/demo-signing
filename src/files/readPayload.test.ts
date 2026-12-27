import { describe, expect, it } from 'vitest'
import { pieceLength } from './encryptPayload'
import { PayloadNotOpened, readPlainPieces, withoutPadding } from './readPayload'
import { bytesOfLength, joined, print } from './testSupport'

// The plain bytes with the padding AES-CBC puts on them: what the ranges of js-lib's read add up to
const padded = (plain: Uint8Array) => {
  const padding = 16 - (plain.length % 16)
  return joined([plain, new Uint8Array(padding).fill(padding)])
}

describe('the padding at the end of the stored bytes', () => {
  it.each([0, 1, 15, 16, 17, 1025])('is taken off %i plain bytes', (length) => {
    const plain = bytesOfLength(length)

    expect(print(withoutPadding(padded(plain)))).toBe(print(plain))
  })

  it('is taken off plain bytes that themselves end like padding', () => {
    const plain = Uint8Array.of(7, 3, 3, 3)

    expect(Array.from(withoutPadding(padded(plain)))).toEqual([7, 3, 3, 3])
  })

  it.each([
    ['nothing', []],
    ['a last byte of 0', [1, 2, 3, 0]],
    ['a last byte of more than a block', [...new Array(31).fill(17), 17]],
    ['a last byte that says more than there is', [4, 4, 4]],
    ['padding bytes that do not all say the same', [9, 9, 2, 3]],
  ])('is not padding for %s: the bytes are not opened', (_, bytes) => {
    expect(() => withoutPadding(Uint8Array.from(bytes))).toThrow(PayloadNotOpened)
  })
})

describe('reading the plain bytes of a payload', () => {
  const readInRanges = async (stored: Uint8Array) => {
    const asked: [number, number][] = []
    const pieces: Uint8Array[] = []
    await readPlainPieces(
      stored.length,
      async (start, end) => {
        asked.push([start, end])
        return stored.slice(start, end)
      },
      (piece) => pieces.push(piece),
    )
    return { asked, pieces }
  }

  // Nothing, the server's test length, a piece less its padding, a piece to the byte, and pieces with a rest
  it.each([0, 1025, pieceLength - 16, pieceLength - 1, pieceLength, 2 * pieceLength + 1025])(
    'gives the %i plain bytes exactly, the padding gone',
    async (length) => {
      const plain = bytesOfLength(length)

      const { pieces } = await readInRanges(padded(plain))

      expect(print(joined(pieces))).toBe(print(plain))
    },
  )

  it('asks in ranges of a piece at most, in order, up to the length of the stored bytes', async () => {
    const { asked } = await readInRanges(padded(bytesOfLength(2 * pieceLength + 1025)))

    expect(asked).toEqual([
      [0, pieceLength],
      [pieceLength, 2 * pieceLength],
      [2 * pieceLength, 2 * pieceLength + 1040],
    ])
  })

  it('asks once more for a piece that is only padding, when the plain bytes fill their pieces', async () => {
    const { asked, pieces } = await readInRanges(padded(bytesOfLength(pieceLength)))

    expect(asked).toEqual([
      [0, pieceLength],
      [pieceLength, pieceLength + 16],
    ])
    expect(pieces.map((piece) => piece.length)).toEqual([pieceLength, 0])
  })

  it.each([0, 8, 24])('does not open %i stored bytes, which are not whole blocks, and asks for nothing', async (storedLength) => {
    let asked = 0
    const read = readPlainPieces(storedLength, async () => (asked++, new Uint8Array()), () => {})

    await expect(read).rejects.toThrow(PayloadNotOpened)
    expect(asked).toBe(0)
  })

  it('does not open stored bytes that do not end in padding', async () => {
    const stored = bytesOfLength(32)

    await expect(readInRanges(stored)).rejects.toThrow(PayloadNotOpened)
  })

  it('fails, and not as bytes that cannot be opened, when a range comes back shorter than asked for', async () => {
    const read = readPlainPieces(32, async () => new Uint8Array(16), () => {})

    await expect(read).rejects.toThrow('Asked for the bytes 0 to 32, got 16 bytes')
    await expect(read).rejects.not.toBeInstanceOf(PayloadNotOpened)
  })

  it('fails when a range cannot be read', async () => {
    const read = readPlainPieces(32, () => Promise.reject(new Error('Could not read the payload')), () => {})

    await expect(read).rejects.toThrow('Could not read the payload')
  })
})
