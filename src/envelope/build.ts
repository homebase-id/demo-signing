import { encodeBase64 } from './base64'
import { maxNumber, type JsonObject } from './canonicalJson'
import { bytesClosureCovers, bytesToSign, checkIntact, checkKeysConfirmed, dataHashOf, isOutsideSignersList, timesSigned, type CurrentKeyOf } from './check'
import { es384, keyTextOfJwk, sameBytes, sha256, verify } from './es384'
import { isIdentity } from './identity'
import {
  bytesOf,
  hashLength,
  inOrder,
  maxClosures,
  nonceLength,
  readContentEntry,
  readUnsignedSignature,
  sha256Name,
  validate,
  validateEnvelope,
} from './read'
import { EnvelopeRefused } from './refused'
import { writeTime } from './time'
import type { EnvelopeContent, EnvelopeSignature, SignedEnvelope } from './types'

export interface NewEnvelope {
  type: string
  subType?: string
  contents: EnvelopeContent[]
  signers?: string[]
  additionalInfo?: JsonObject
  time?: Date // now when left out
}

// The private key stays with the caller: only the bytes to sign go to its function
export interface Signer {
  identity: string
  publicKeyJwk: string // the JSON text of the JWK of the signer's public key on P-384
  sign: (bytes: Uint8Array) => Promise<Uint8Array> // ES384, the raw signature: r then s, 96 bytes
  role?: string
  time?: Date // now when left out
}

export async function contentFromBytes(name: string, bytes: Uint8Array, nonce?: Uint8Array): Promise<EnvelopeContent> {
  const contentNonce = nonce ?? crypto.getRandomValues(new Uint8Array(nonceLength))

  return contentFromHash(name, await sha256(nonceThenBytes(contentNonce, bytes)), bytes.length, contentNonce)
}

// Whether the bytes are exactly the content the entry stands for; false too for an entry the format does not allow
export async function contentMatches(content: EnvelopeContent, bytes: Uint8Array): Promise<boolean> {
  let entry: EnvelopeContent
  try {
    entry = readContentEntry(content)
  } catch (e) {
    if (e instanceof EnvelopeRefused) return false
    throw e
  }

  if (bytes.length !== entry.ContentLength) return false

  return sameBytes(await sha256(nonceThenBytes(bytesOf(entry.ContentNonce), bytes)), bytesOf(entry.ContentHash))
}

function nonceThenBytes(nonce: Uint8Array, bytes: Uint8Array): Uint8Array {
  const both = new Uint8Array(nonce.length + bytes.length)
  both.set(nonce)
  both.set(bytes, nonce.length)
  return both
}

// For a content the caller hashes: contentHash is the SHA-256 of the nonce followed by the content's bytes
export function contentFromHash(name: string, contentHash: Uint8Array, contentLength: number, contentNonce: Uint8Array): EnvelopeContent {
  if (contentHash.length !== hashLength) throw new EnvelopeRefused(`The content needs a ContentHash of ${hashLength} bytes`)
  if (contentNonce.length !== nonceLength) throw new EnvelopeRefused(`The content needs a ContentNonce of ${nonceLength} bytes`)

  if (!Number.isInteger(contentLength) || contentLength < 0 || contentLength > maxNumber)
    throw new EnvelopeRefused('The content has a ContentLength that is not a length')

  return {
    Name: name,
    ContentHash: encodeBase64(contentHash),
    ContentHashAlgorithm: sha256Name,
    ContentLength: contentLength,
    ContentNonce: encodeBase64(contentNonce),
  }
}

export function createEnvelope(parts: NewEnvelope): SignedEnvelope {
  const envelope = validateEnvelope({
    Version: 1,
    EnvelopeType: parts.type,
    ...(parts.subType !== undefined && { EnvelopeSubType: parts.subType }),
    TimeStamp: writeTime(parts.time ?? new Date(), 'The envelope'),
    Contents: parts.contents,
    ...(parts.signers && { Signers: parts.signers }),
    ...(parts.additionalInfo && { AdditionalInfo: parts.additionalInfo }),
  })

  return { Envelope: envelope, Signatures: [], NotariusPublicus: [] }
}

// Gives a new signed envelope; the one given is left as it is
export async function signEnvelope(signed: SignedEnvelope, signer: Signer): Promise<SignedEnvelope> {
  const valid = await validate(signed)
  const identity = signer.identity

  if (valid.NotariusPublicus.length > 0)
    throw new EnvelopeRefused('The envelope is closed: after the first closure nobody else signs')
  if (timesSigned(valid, identity) > 0) throw new EnvelopeRefused(`${identity} has already signed: an identity signs once`)
  if (isOutsideSignersList(valid.Envelope, identity)) throw new EnvelopeRefused(`${identity} is not on the Signers list`)

  const signature = await signatureOver(await dataHashOf(valid.Envelope), signer, 'signature')
  return { ...valid, Signatures: inOrder([...valid.Signatures, signature]) }
}

/**
 * Closes the envelope: the notarius signs over it, every signature and the closures before. It runs the two checks first, and does not
 * close when one fails; currentKeyOf says each identity's signing key. An envelope that not everybody on its Signers list has signed can
 * be closed too: whether it is complete is the caller's to ask. Gives a new signed envelope
 */
export async function closeEnvelope(signed: SignedEnvelope, notarius: Signer, currentKeyOf: CurrentKeyOf): Promise<SignedEnvelope> {
  const valid = await validate(signed)
  const before = valid.NotariusPublicus
  if (before.length >= maxClosures) throw new EnvelopeRefused(`The envelope carries ${maxClosures} closures, and takes no more`)
  await assertIntact(valid)
  const { notConfirmed } = await checkKeysConfirmed(valid, currentKeyOf)
  if (notConfirmed.length) throw new EnvelopeRefused(`Not the signing key of ${notConfirmed[0]}: the envelope is not closed over it`)

  const dataHash = encodeBase64(await sha256(bytesClosureCovers(valid, before.length)))
  const closed = { ...valid, NotariusPublicus: [...before, await signatureOver(dataHash, notarius, 'closure')] }
  await assertIntact(closed) // a signature may be dated too long after it
  return closed
}

// A signature and a closure are made the same way: only what the hash is of differs
async function signatureOver(dataHash: string, { identity, publicKeyJwk, role, time, sign }: Signer, what: string): Promise<EnvelopeSignature> {
  if (!isIdentity(identity)) throw new EnvelopeRefused(`A ${what} needs an identity: a domain name in lower case`)

  const unsigned = await readUnsignedSignature({
    Version: 1,
    DataHash: dataHash,
    DataHashAlgorithm: sha256Name,
    Identity: identity,
    PublicKeyJwkBase64Url: keyTextOfJwk(publicKeyJwk),
    TimeStamp: writeTime(time ?? new Date(), `The ${what} of ${identity}`),
    SignatureAlgorithm: es384,
    ...(role !== undefined && { Role: role }),
  })

  const bytes = bytesToSign(unsigned)
  const rawSignature = await sign(bytes)
  if (!(await verify(unsigned.PublicKeyJwkBase64Url, bytes, rawSignature)))
    throw new EnvelopeRefused(`Not the signature of ${identity}'s key over the bytes to sign`)
  return { ...unsigned, Signature: encodeBase64(rawSignature) }
}

// Without the signature of an identity, when there is one. Not of an envelope that is closed: a closure covers them all
export function withoutSignatureOf(signed: SignedEnvelope, identity: string): SignedEnvelope {
  if (signed.NotariusPublicus.length > 0) throw new EnvelopeRefused('The envelope is closed: no signature is taken out of it')
  return { ...signed, Signatures: signed.Signatures.filter((signature) => signature.Identity !== identity) }
}

// Takes in a signature that was made elsewhere, over the same envelope; refuses one with which the envelope would not
// be intact. Gives a new signed envelope. Whose the key is, is the caller's to ask
export async function addSignature(signed: SignedEnvelope, signature: EnvelopeSignature): Promise<SignedEnvelope> {
  const both = await validate({ ...signed, Signatures: [...signed.Signatures, signature] })
  await assertIntact(both)
  return both
}

async function assertIntact(signed: SignedEnvelope): Promise<void> {
  const { intact, problem } = await checkIntact(signed)
  if (!intact) throw new EnvelopeRefused(problem ?? 'The envelope is not intact')
}
