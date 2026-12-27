import { encodeBase64 } from './base64'
import { canonicalJsonBytes, maxNumber, type JsonObject } from './canonicalJson'
import { bytesToSign, isOutsideSignersList, timesSigned } from './check'
import { keyTextOfJwk, sha256, verify } from './es384'
import { isIdentity } from './identity'
import {
  hashLength,
  inOrder,
  nonceLength,
  readUnsignedSignature,
  sha256Name,
  validate,
  validateEnvelope,
} from './read'
import { EnvelopeRefused } from './refused'
import { writeTime } from './time'
import type { EnvelopeContent, SignedEnvelope } from './types'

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
  if (contentNonce.length !== nonceLength) throw new EnvelopeRefused(`The content needs a ContentNonce of ${nonceLength} bytes`)

  const nonceThenBytes = new Uint8Array(contentNonce.length + bytes.length)
  nonceThenBytes.set(contentNonce)
  nonceThenBytes.set(bytes, contentNonce.length)

  return contentFromHash(name, await sha256(nonceThenBytes), bytes.length, contentNonce)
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

  if (!isIdentity(identity)) throw new EnvelopeRefused('A signature needs an identity: a domain name in lower case')
  if (valid.NotariusPublicus.length > 0)
    throw new EnvelopeRefused('The envelope is closed: after the first closure nobody else signs')
  if (timesSigned(valid, identity) > 0) throw new EnvelopeRefused(`${identity} has already signed: an identity signs once`)
  if (isOutsideSignersList(valid.Envelope, identity)) throw new EnvelopeRefused(`${identity} is not on the Signers list`)

  const unsigned = await readUnsignedSignature({
    Version: 1,
    DataHash: encodeBase64(await sha256(canonicalJsonBytes(valid.Envelope))),
    DataHashAlgorithm: sha256Name,
    Identity: identity,
    PublicKeyJwkBase64Url: keyTextOfJwk(signer.publicKeyJwk),
    TimeStamp: writeTime(signer.time ?? new Date(), `The signature of ${identity}`),
    SignatureAlgorithm: 'ES384',
    ...(signer.role !== undefined && { Role: signer.role }),
  })

  const bytes = bytesToSign(unsigned)
  const rawSignature = await signer.sign(bytes)
  if (!(await verify(unsigned.PublicKeyJwkBase64Url, bytes, rawSignature)))
    throw new EnvelopeRefused(`Not the signature of ${identity}'s key over the bytes to sign`)

  return {
    Envelope: valid.Envelope,
    Signatures: inOrder([...valid.Signatures, { ...unsigned, Signature: encodeBase64(rawSignature) }]),
    NotariusPublicus: valid.NotariusPublicus,
  }
}
