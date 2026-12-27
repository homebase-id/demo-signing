import { pieceLength } from './encryptPayload'

export class PayloadNotOpened extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'PayloadNotOpened'
  }
}

const blockLength = 16

// Start and end are counted in the stored bytes
export type ReadRange = (start: number, end: number) => Promise<Uint8Array>

export interface SigningReader {
  envelope: () => Promise<Uint8Array>
  rangeOf: (payloadKey: string) => ReadRange
}

// The padding is taken off here: js-lib's ranged read gives it back as content when a range reaches the payload's
// end, where a whole read strips it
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

export function withoutPadding(lastPiece: Uint8Array): Uint8Array {
  const padding = lastPiece[lastPiece.length - 1]
  const plainLength = lastPiece.length - padding
  const isPadding = padding >= 1 && padding <= blockLength && plainLength >= 0
  if (!isPadding || !lastPiece.subarray(plainLength).every((byte) => byte === padding))
    throw new PayloadNotOpened('The stored bytes do not end in padding')

  return lastPiece.subarray(0, plainLength)
}
