import { pieceLength } from './encryptPayload'

export class PayloadNotOpened extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'PayloadNotOpened'
  }
}

const blockLength = 16

// Start and end are counted in the stored bytes. What comes is plain, and ends where the content does: the range
// that reaches the end of the stored bytes comes shorter, by the padding
export type ReadRange = (start: number, end: number) => Promise<Uint8Array>

export interface SigningReader {
  envelope: () => Promise<Uint8Array>
  rangeOf: (payloadKey: string) => ReadRange
}

export async function readPlainPieces(storedLength: number, readRange: ReadRange, eachPiece: (piece: Uint8Array) => void) {
  if (storedLength < blockLength || storedLength % blockLength !== 0)
    throw new PayloadNotOpened(`${storedLength} stored bytes are not whole AES blocks`)

  for (let start = 0; start < storedLength; start += pieceLength) {
    const end = Math.min(start + pieceLength, storedLength)
    const piece = await readRange(start, end)
    if (end < storedLength && piece.length !== end - start) throw new Error(`Asked for the bytes ${start} to ${end}, got ${piece.length} bytes`)
    eachPiece(piece)
  }
}
