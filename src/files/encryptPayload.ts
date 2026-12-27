import type { PayloadHash } from '@homebase-id/js-lib/core'
import { streamEncryptWithCbc } from '@homebase-id/js-lib/helpers'
import { newHash, payloadHash } from './payloadHash'

// A multiple of the 16 bytes of an AES block: js-lib's chaining needs that of every piece but the last
export const pieceLength = 4 * 1024 * 1024

// A payload as js-lib takes one that is already encrypted: the bytes to send, their IV and their hash
export interface EncryptedPayload {
  encrypted: Blob
  iv: Uint8Array
  hash: PayloadHash
}

/**
 * One pass over the bytes, a piece at a time: each plain piece goes to eachPlainPiece and into the hash of the plain
 * bytes, then through AES-CBC as js-lib chains it, and the encrypted piece into the hash of the stored bytes.
 * The plain bytes are never whole in memory; the encrypted ones are, once.
 */
export async function encryptPayload(
  plain: Blob,
  fileKey: Uint8Array,
  contentType: string,
  eachPlainPiece: (piece: Uint8Array) => void = () => {},
): Promise<EncryptedPayload> {
  const iv = crypto.getRandomValues(new Uint8Array(16))
  const plainHash = newHash()
  const storedHash = newHash()

  let at = 0
  const plainPieces = new ReadableStream<Uint8Array>({
    // Nothing is one piece too: js-lib ends with the padding of the last piece it was given
    async pull(controller) {
      const piece = new Uint8Array(await plain.slice(at, at + pieceLength).arrayBuffer())
      at += pieceLength
      plainHash.update(piece)
      eachPlainPiece(piece)
      controller.enqueue(piece)
      if (at >= plain.size) controller.close()
    },
  })

  // Grown a piece at a time, so the pieces are not held a second time beside it
  let encrypted = new Blob([], { type: contentType })
  const encryptedPieces = (await streamEncryptWithCbc(plainPieces, fileKey, iv)).getReader()
  for (let read = await encryptedPieces.read(); !read.done; read = await encryptedPieces.read()) {
    const piece = new Uint8Array(read.value)
    storedHash.update(piece)
    encrypted = new Blob([encrypted, piece], { type: contentType })
  }

  return {
    encrypted,
    iv,
    hash: await payloadHash(plainHash.digest(), storedHash.digest(), fileKey, iv),
  }
}
