import { encodeBase64 } from './base64'
import { canonicalJsonBytes } from './canonicalJson'
import { isSameKey, keyTextOfJwk, sameBytes, sha256, verify } from './es384'
import { bytesOf, validate, type UnsignedSignature } from './read'
import { EnvelopeRefused } from './refused'
import { readTime } from './time'
import type { Envelope, EnvelopeSignature, SignedEnvelope } from './types'

// A signer's clock may run a little ahead of the notarius' clock
export const clockToleranceSeconds = 5 * 60

// Says nothing about whose the keys are: that is the other result
export interface IntactResult {
  intact: boolean
  complete: boolean // intact, with a Signers list, and all on it have signed
  problem?: string
}

export interface KeysResult {
  keysConfirmed: boolean
  notConfirmed: string[] // the identities whose key was not confirmed
}

// The identity's current public signing key as the JSON text of its JWK; undefined when it has none
export type CurrentKeyOf = (identity: string) => Promise<string | undefined>

export async function checkIntact(signed: SignedEnvelope): Promise<IntactResult> {
  let valid: SignedEnvelope
  try {
    valid = await validate(signed)
  } catch (e) {
    if (e instanceof EnvelopeRefused) return { intact: false, complete: false, problem: e.message }
    throw e
  }

  const problem = await findIntactProblem(valid)
  if (problem) return { intact: false, complete: false, problem }

  const signers = valid.Envelope.Signers
  return { intact: true, complete: signers !== undefined && signers.every((signer) => timesSigned(valid, signer) > 0) }
}

// The keys of an envelope nobody has signed are not confirmed: nothing was
export async function checkKeysConfirmed(signed: SignedEnvelope, currentKeyOf: CurrentKeyOf): Promise<KeysResult> {
  const valid = await validate(signed)

  // An identity is asked once, however many times it has signed or closed
  const asked = new Map<string, string | undefined>()
  const notConfirmed: string[] = []
  for (const signature of [...valid.Signatures, ...valid.NotariusPublicus]) {
    if (!asked.has(signature.Identity)) asked.set(signature.Identity, await currentKeyOf(signature.Identity))
    const current = asked.get(signature.Identity)
    if (current === undefined || !carriesKey(signature, current)) notConfirmed.push(signature.Identity)
  }

  return { keysConfirmed: valid.Signatures.length > 0 && notConfirmed.length === 0, notConfirmed }
}

// The same key, however each JWK is written; publicKeyJwk is a JWK's JSON text
export function carriesKey(signature: EnvelopeSignature, publicKeyJwk: string): boolean {
  return isSameKey(signature.PublicKeyJwkBase64Url, keyTextOfJwk(publicKeyJwk))
}

async function findIntactProblem(signed: SignedEnvelope): Promise<string | undefined> {
  const { Envelope: envelope, Signatures: signatures, NotariusPublicus: closures } = signed

  if (signatures.length < 1) return 'Nobody has signed the envelope'

  const envelopeHash = await sha256(canonicalJsonBytes(envelope))
  for (const signature of signatures) {
    if (!covers(signature, envelopeHash)) return `The signature of ${signature.Identity} does not cover this envelope`
    if (!(await verifySignature(signature))) return `The signature of ${signature.Identity} does not verify`
  }

  const twice = signatures.find((signature) => timesSigned(signed, signature.Identity) > 1)
  if (twice) return `${twice.Identity} has signed twice`

  const outsider = signatures.find((signature) => isOutsideSignersList(envelope, signature.Identity))
  if (outsider) return `${outsider.Identity} has signed and is not on the Signers list`

  for (const [i, closure] of closures.entries()) {
    if (!covers(closure, await sha256(bytesClosureCovers(signed, i))))
      return `The closure of ${closure.Identity} does not cover this envelope and what was signed before it`
    if (!(await verifySignature(closure))) return `The closure of ${closure.Identity} does not verify`
  }

  if (closures.length > 0) {
    const latest = secondsOf(closures[0]) + clockToleranceSeconds
    const late = signatures.find((signature) => secondsOf(signature) > latest)
    if (late)
      return `The signature of ${late.Identity} is dated more than ${clockToleranceSeconds / 60} minutes after the first closure`
  }

  return undefined
}

// The DataHash of every signature over this envelope
export const dataHashOf = async (envelope: Envelope): Promise<string> => encodeBase64(await sha256(canonicalJsonBytes(envelope)))

export function timesSigned(signed: SignedEnvelope, identity: string): number {
  return signed.Signatures.filter((signature) => signature.Identity === identity).length
}

export function isOutsideSignersList(envelope: Envelope, identity: string): boolean {
  return envelope.Signers !== undefined && !envelope.Signers.includes(identity)
}

export function bytesToSign(signature: UnsignedSignature | EnvelopeSignature): Uint8Array {
  const unsigned: Record<string, unknown> = { ...signature }
  delete unsigned.Signature
  return canonicalJsonBytes(unsigned)
}

// closuresBefore is 0 for the first closure: each covers the envelope, the signatures and the closures before it
export function bytesClosureCovers(signed: SignedEnvelope, closuresBefore: number): Uint8Array {
  return canonicalJsonBytes({
    Envelope: signed.Envelope,
    Signatures: signed.Signatures,
    NotariusPublicus: signed.NotariusPublicus.slice(0, closuresBefore),
  })
}

function covers(signature: EnvelopeSignature, dataHash: Uint8Array): boolean {
  return sameBytes(bytesOf(signature.DataHash), dataHash)
}

function verifySignature(signature: EnvelopeSignature): Promise<boolean> {
  return verify(signature.PublicKeyJwkBase64Url, bytesToSign(signature), bytesOf(signature.Signature))
}

function secondsOf(signature: EnvelopeSignature): number {
  const seconds = readTime(signature.TimeStamp)
  if (seconds === undefined) throw new EnvelopeRefused(`${signature.TimeStamp} is not a time`)
  return seconds
}
