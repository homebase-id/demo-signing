import { pieceLength } from './encryptPayload'

// Start and end are counted in the stored bytes; what comes is plain, so the last range comes shorter by the padding
export type ReadRange = (start: number, end: number) => Promise<Uint8Array>

export interface ContractReader {
  envelope: () => Promise<Uint8Array>
  rangeOf: (payloadKey: string) => ReadRange // of one of its documents
}

// What AES-CBC makes of so many plain bytes: padded to the next whole block
export const storedLengthOf = (plainLength: number) => (Math.floor(plainLength / 16) + 1) * 16

export async function readPlainPieces(storedLength: number, readRange: ReadRange, eachPiece: (piece: Uint8Array) => void) {
  for (let start = 0; start < storedLength; start += pieceLength) {
    const end = Math.min(start + pieceLength, storedLength)
    const piece = await readRange(start, end)
    if (end < storedLength && piece.length !== end - start) throw new Error(`Asked for the bytes ${start} to ${end}, got ${piece.length} bytes`)
    eachPiece(piece)
  }
}
