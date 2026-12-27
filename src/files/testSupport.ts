import type { PayloadFileWithManualEncryption } from '@homebase-id/js-lib/core'
import { cbcDecrypt } from '@homebase-id/js-lib/helpers'
import { blake3 } from '@noble/hashes/blake3.js'
import { concatBytes } from '@noble/hashes/utils.js'
import { hex, signerWithANewKey, utf8 } from '../envelope/testSupport'
import { signAndStore, type SigningStep } from '../sign/signFiles'
import { pieceLength } from './encryptPayload'
import type { SigningUpload } from './storedSigning'

// What the tests of the files share

export const identity = 'frodo.dotyou.cloud'

export const bytesOfLength = (length: number) => Uint8Array.from({ length }, (_, i) => (i * 31 + (i >> 8)) % 251)

export const blobBytes = async (blob: Blob) => new Uint8Array(await blob.arrayBuffer())

// For comparing bytes too many to print: a failed test shows two short texts
export const print = (bytes: Uint8Array) => `${bytes.length} bytes, BLAKE3 ${hex(blake3(bytes))}`

// The plain bytes with the padding AES-CBC puts on them: what the ranges of js-lib's read add up to
export const padded = (plain: Uint8Array) => {
  const padding = 16 - (plain.length % 16)
  return concatBytes(plain, new Uint8Array(padding).fill(padding))
}

export const opened = async (payload: Pick<PayloadFileWithManualEncryption, 'payload' | 'iv'>, fileKey: Uint8Array) =>
  cbcDecrypt(await blobBytes(payload.payload), payload.iv, fileKey)

// Two pieces and a rest, so a read of it has a first, a middle and a last range
export const contract = bytesOfLength(2 * pieceLength + 1025)
export const annex = utf8('Annex: one second breakfast.\n')
export const theFiles = () => [
  new File([contract], 'Contract with Sam.pdf', { type: 'application/pdf' }),
  new File([annex], 'annex.txt', { type: 'text/plain' }),
]

// Signed with a key made now, and handed to a store that only keeps what it is given
export async function signedIntoAStore(files = theFiles()) {
  const signer = await signerWithANewKey(identity)
  const uploads: SigningUpload[] = []
  const steps: SigningStep[] = []
  const signed = await signAndStore(files, signer, async (upload) => void uploads.push(upload), (step) => steps.push(step))
  return { signer, signed, uploads, steps }
}
