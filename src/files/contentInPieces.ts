import { sha256 } from '@noble/hashes/sha2.js'
import { contentFromHash, nonceLength, type EnvelopeContent } from '../envelope'

// The browser's own SHA-256 takes only bytes that are whole in memory
export function contentInPieces(name: string, nonce: Uint8Array = crypto.getRandomValues(new Uint8Array(nonceLength))) {
  const hash = sha256.create().update(nonce)
  let length = 0

  return {
    add(piece: Uint8Array) {
      hash.update(piece)
      length += piece.length
    },
    content: (): EnvelopeContent => contentFromHash(name, hash.clone().digest(), length, nonce),
  }
}
