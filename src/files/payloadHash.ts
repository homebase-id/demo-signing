import type { PayloadHash } from '@homebase-id/js-lib/core'
import { cbcEncrypt } from '@homebase-id/js-lib/helpers'
import { blake3 } from '@noble/hashes/blake3.js'

// A payload's hash as docs/payload-hashes.md of odin-core says. BLAKE3 is what Homebase's other apps send. Hashing
// in pieces is the one thing here a library does and not the browser: a hash has no key to leak.
export const hashAlgorithm = 'blake3'
export const newHash = () => blake3.create()

// Derived from the payload's IV, so nothing more is stored, and never the payload's IV itself
export const contentHashIv = (payloadIv: Uint8Array) => payloadIv.map((byte) => byte ^ 0xaa)

// The hash of the plain bytes says which file somebody holds, so the identity gets it encrypted with the file's key
export const lockContentHash = (plainHash: Uint8Array, fileKey: Uint8Array, payloadIv: Uint8Array) =>
  cbcEncrypt(plainHash, contentHashIv(payloadIv), fileKey)

// storedHash is the hash of the bytes as they are sent and stored: the encrypted ones
export async function payloadHash(
  plainHash: Uint8Array,
  storedHash: Uint8Array,
  fileKey: Uint8Array,
  payloadIv: Uint8Array,
): Promise<PayloadHash> {
  return { algorithm: hashAlgorithm, storedHash, contentHash: await lockContentHash(plainHash, fileKey, payloadIv) }
}
