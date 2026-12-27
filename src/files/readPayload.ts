import { pieceLength } from './encryptPayload'

// The stored bytes are not what AES-CBC makes of any bytes: nothing can be said of what they hold
export class PayloadNotOpened extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'PayloadNotOpened'
  }
}

const blockLength = 16

// The plain bytes [start, end) of a payload, as js-lib's ranged read gives them: counted in the encrypted bytes,
// where a range that reaches the end comes with the padding still on it
export type ReadRange = (start: number, end: number) => Promise<Uint8Array>

/**
 * A payload's plain bytes, a piece at a time, read in ranges up to the length of its stored bytes. Nobody's word is
 * taken for the plain length: it shows in the padding, which is taken off the last piece here.
 */
export async function readPlainPieces(storedLength: number, readRange: ReadRange, eachPiece: (piece: Uint8Array) => void) {
  if (storedLength < blockLength || storedLength % blockLength !== 0)
    throw new PayloadNotOpened(`${storedLength} stored bytes are not whole AES blocks`)

  for (let start = 0; start < storedLength; start += pieceLength) {
    const end = Math.min(start + pieceLength, storedLength)
    const piece = await readRange(start, end)
    if (piece.length !== end - start) throw new Error(`Asked for the bytes ${start} to ${end}, got ${piece.length} bytes`)
    eachPiece(end === storedLength ? withoutPadding(piece) : piece)
  }
}

// PKCS7: the last byte says how many bytes of padding there are, 1 to 16, and each of them says the same
export function withoutPadding(lastPiece: Uint8Array): Uint8Array {
  const padding = lastPiece[lastPiece.length - 1]
  const plainLength = lastPiece.length - padding
  if (lastPiece.length === 0 || padding < 1 || padding > blockLength || plainLength < 0)
    throw new PayloadNotOpened('The stored bytes do not end in padding')
  if (!lastPiece.subarray(plainLength).every((byte) => byte === padding))
    throw new PayloadNotOpened('The stored bytes do not end in padding')

  return lastPiece.subarray(0, plainLength)
}
