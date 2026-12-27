import { sha256 } from '@noble/hashes/sha2.js'
import { contentFromHash, type EnvelopeContent } from '../envelope'
import { nonceLength } from '../envelope/read'

/**
 * An envelope's entry for a content whose bytes come a piece at a time: the format's hash is the SHA-256 of the
 * nonce followed by the bytes. The browser's own SHA-256 takes only bytes that are whole in memory.
 */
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
