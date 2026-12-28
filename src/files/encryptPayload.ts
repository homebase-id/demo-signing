import type { PayloadHash } from '@homebase-id/js-lib/core'
import { streamEncryptWithCbc } from '@homebase-id/js-lib/helpers'
import { newHash, payloadHash } from './payloadHash'

export const pieceLength = 4 * 1024 * 1024

export interface EncryptedPayload {
  encrypted: Blob
  iv: Uint8Array
  hash: PayloadHash
}

// The plain bytes are never whole in memory; the encrypted ones are, once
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
    async pull(controller) {
      if (at >= plain.size) return controller.close()
      const piece = new Uint8Array(await plain.slice(at, at + pieceLength).arrayBuffer())
      at += pieceLength
      plainHash.update(piece)
      eachPlainPiece(piece)
      controller.enqueue(piece)
    },
  })

  // Grown a piece at a time, so the pieces are not held a second time beside it
  let encrypted = new Blob([], { type: contentType })
  const encryptedPieces = (await streamEncryptWithCbc(plainPieces, fileKey, iv)).getReader()
  for (let read = await encryptedPieces.read(); !read.done; read = await encryptedPieces.read()) {
    storedHash.update(read.value)
    encrypted = new Blob([encrypted, read.value as Uint8Array<ArrayBuffer>], { type: contentType })
  }

  return {
    encrypted,
    iv,
    hash: await payloadHash(plainHash.digest(), storedHash.digest(), fileKey, iv),
  }
}
