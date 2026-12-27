import { blake3 } from '@noble/hashes/blake3.js'

// What the tests of the files share

export const hex = (bytes: Uint8Array) => Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')

export const fromHex = (text: string) => new Uint8Array(text.match(/../g)!.map((pair) => parseInt(pair, 16)))

export const bytesOfLength = (length: number) => Uint8Array.from({ length }, (_, i) => (i * 31 + (i >> 8)) % 251)

export const bytesOf = async (blob: Blob) => new Uint8Array(await blob.arrayBuffer())

// For comparing bytes too many to print: a failed test shows two short texts
export const print = (bytes: Uint8Array) => `${bytes.length} bytes, BLAKE3 ${hex(blake3(bytes))}`

export function joined(pieces: Uint8Array[]): Uint8Array {
  const all = new Uint8Array(pieces.reduce((sum, piece) => sum + piece.length, 0))
  let at = 0
  for (const piece of pieces) {
    all.set(piece, at)
    at += piece.length
  }
  return all
}
