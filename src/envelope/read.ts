import { decodeBase64 } from './base64'
import { canonicalJson, findValueProblem, parseJson, type JsonObject } from './canonicalJson'
import { curve, es384, isPublicKey, signatureLength } from './es384'
import { isIdentity } from './identity'
import { EnvelopeRefused } from './refused'
import { readTime, timeExample } from './time'
import type { Envelope, EnvelopeContent, EnvelopeSignature, SignedEnvelope } from './types'

export const maxClosures = 100

export const sha256Name = 'SHA-256'
export const hashLength = 32
export const nonceLength = 32

const currentVersion = 1

export type UnsignedSignature = Omit<EnvelopeSignature, 'Signature'>

export async function readSignedEnvelope(json: string | Uint8Array): Promise<SignedEnvelope> {
  return validate(parseJson(json))
}

// As it is stored and shown: laid out for a person to read
export const envelopeAsJson = (signed: SignedEnvelope): string => JSON.stringify(signed, null, 2)

export async function writeSignedEnvelope(signed: SignedEnvelope): Promise<string> {
  return canonicalJson(await validate(signed))
}

// The members are the caller's to set, so everything that takes a signed envelope asks here first
export async function validate(document: unknown): Promise<SignedEnvelope> {
  const { envelope, signatures, closures } = openDocument(document)

  return {
    Envelope: envelope,
    Signatures: inOrder(await readSignatures(signatures, 'Signatures')),
    NotariusPublicus: await readSignatures(closures, 'NotariusPublicus'),
  }
}

// Wrapped as a document, so its levels of nesting are counted from where a reader counts them
export function validateEnvelope(envelope: Envelope): Envelope {
  return openDocument({ Envelope: envelope }).envelope
}

// Every time has the one spelling, so the order of the texts is the order of the times
export function inOrder(signatures: EnvelopeSignature[]): EnvelopeSignature[] {
  const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)
  return [...signatures].sort((a, b) => compare(a.TimeStamp, b.TimeStamp) || compare(a.Identity, b.Identity))
}

// For base64 that was read before, so is known to be the one spelling
export function bytesOf(base64: string): Uint8Array {
  const bytes = decodeBase64(base64)
  if (!bytes) throw new EnvelopeRefused(`${base64} has to be standard base64 with padding`)
  return bytes
}

// A signature that is being made: all of it but the Signature
export async function readUnsignedSignature(value: unknown): Promise<UnsignedSignature> {
  const problem = findValueProblem(value)
  if (problem) throw new EnvelopeRefused(problem)

  const unsigned = readUnsignedMembers(new Members(value, 'The signature', unsignedMembers))
  await throwIfSignatureProblem(unsigned, `The signature of ${unsigned.Identity}`)
  return unsigned
}

function openDocument(document: unknown): { envelope: Envelope; signatures: unknown[]; closures: unknown[] } {
  // The levels of nesting are counted from the document, so its values are checked as a whole
  const problem = findValueProblem(document)
  if (problem) throw new EnvelopeRefused(problem)

  const members = new Members(document, 'The signed envelope', ['Envelope', 'Signatures', 'NotariusPublicus'])

  // More closures than an envelope carries are refused before any part of the document is read
  const closures = members.optionalList('NotariusPublicus') ?? []
  if (closures.length > maxClosures)
    throw new EnvelopeRefused(`NotariusPublicus holds ${closures.length} closures: an envelope carries at most ${maxClosures} closures`)

  const envelope = readEnvelope(members.value('Envelope'))
  return { envelope, signatures: members.optionalList('Signatures') ?? [], closures }
}

function readEnvelope(value: unknown): Envelope {
  const where = 'Envelope'
  const members = new Members(value, where, [
    'Version',
    'EnvelopeType',
    'EnvelopeSubType',
    'TimeStamp',
    'Contents',
    'Signers',
    'AdditionalInfo',
  ])

  const envelope = leavingOutWhatHasNoValue({
    Version: members.version(),
    EnvelopeType: members.text('EnvelopeType'),
    EnvelopeSubType: members.optionalText('EnvelopeSubType'),
    TimeStamp: members.time('TimeStamp'),
    Contents: members.list('Contents').map((content, i) => readContent(content, `${where}.Contents[${i}]`)),
    Signers: members.optionalList('Signers')?.map((signer, i) => readIdentity(signer, `${where}.Signers[${i}]`)),
    AdditionalInfo: members.optionalObject('AdditionalInfo'),
  })
  const { Contents: contents, Signers: signers } = envelope

  if (contents.length < 1) throw new EnvelopeRefused('The envelope has no Contents; it needs at least one')
  contents.forEach((content, i) => throwIfContentProblem(content, `Contents[${i}]`))

  if (signers && signers.length < 1)
    throw new EnvelopeRefused('The Signers list is empty; an envelope anyone may sign has no list')
  if (signers && new Set(signers).size !== signers.length)
    throw new EnvelopeRefused('The Signers list names an identity twice')

  return envelope
}

// A member that has no value is left out: it is never written as null, and never signed
function leavingOutWhatHasNoValue<T extends object>(members: T): T {
  return Object.fromEntries(Object.entries(members).filter(([, value]) => value !== undefined)) as T
}

// One entry on its own, held to what the reader holds every entry of an envelope to
export function readContentEntry(value: unknown): EnvelopeContent {
  const content = readContent(value, 'The content')
  throwIfContentProblem(content, 'The content')
  return content
}

function readContent(value: unknown, where: string): EnvelopeContent {
  const members = new Members(value, where, ['Name', 'ContentHash', 'ContentHashAlgorithm', 'ContentLength', 'ContentNonce'])

  return {
    Name: members.text('Name'),
    ContentHash: members.base64('ContentHash'),
    ContentHashAlgorithm: members.text('ContentHashAlgorithm') as EnvelopeContent['ContentHashAlgorithm'],
    ContentLength: members.number('ContentLength'),
    ContentNonce: members.base64('ContentNonce'),
  }
}

function throwIfContentProblem(content: EnvelopeContent, where: string): void {
  if (content.ContentHashAlgorithm !== sha256Name)
    throw new EnvelopeRefused(`${where} has the ContentHashAlgorithm ${content.ContentHashAlgorithm}; the one known is ${sha256Name}`)
  if (bytesOf(content.ContentHash).length !== hashLength)
    throw new EnvelopeRefused(`${where} needs a ContentHash of ${hashLength} bytes`)
  if (bytesOf(content.ContentNonce).length !== nonceLength)
    throw new EnvelopeRefused(`${where} needs a ContentNonce of ${nonceLength} bytes`)
  if (content.ContentLength < 0) throw new EnvelopeRefused(`${where} has a ContentLength that is not a length`)
}

async function readSignatures(list: unknown[], name: string): Promise<EnvelopeSignature[]> {
  const signatures: EnvelopeSignature[] = []
  for (const [i, value] of list.entries()) signatures.push(await readSignature(value, `${name}[${i}]`))
  return signatures
}

const unsignedMembers = [
  'Version',
  'DataHash',
  'DataHashAlgorithm',
  'Identity',
  'PublicKeyJwkBase64Url',
  'TimeStamp',
  'SignatureAlgorithm',
  'Role',
]

async function readSignature(value: unknown, where: string): Promise<EnvelopeSignature> {
  const members = new Members(value, where, [...unsignedMembers, 'Signature'])
  const unsigned = readUnsignedMembers(members)
  const signature = members.base64('Signature')

  const who = `${where}: The signature of ${unsigned.Identity}`
  await throwIfSignatureProblem(unsigned, who)
  if (bytesOf(signature).length !== signatureLength)
    throw new EnvelopeRefused(`${who} needs a raw Signature of ${signatureLength} bytes`)

  return { ...unsigned, Signature: signature }
}

function readUnsignedMembers(members: Members): UnsignedSignature {
  return leavingOutWhatHasNoValue({
    Version: members.version(),
    DataHash: members.base64('DataHash'),
    DataHashAlgorithm: members.text('DataHashAlgorithm') as UnsignedSignature['DataHashAlgorithm'],
    Identity: members.identity('Identity'),
    PublicKeyJwkBase64Url: members.text('PublicKeyJwkBase64Url'),
    TimeStamp: members.time('TimeStamp'),
    SignatureAlgorithm: members.text('SignatureAlgorithm') as UnsignedSignature['SignatureAlgorithm'],
    Role: members.optionalText('Role'),
  })
}

async function throwIfSignatureProblem(signature: UnsignedSignature, who: string): Promise<void> {
  if (signature.DataHashAlgorithm !== sha256Name)
    throw new EnvelopeRefused(`${who} has the DataHashAlgorithm ${signature.DataHashAlgorithm}; the one known is ${sha256Name}`)
  if (signature.SignatureAlgorithm !== es384)
    throw new EnvelopeRefused(`${who} has the SignatureAlgorithm ${signature.SignatureAlgorithm}; the one known is ${es384}`)
  if (bytesOf(signature.DataHash).length !== hashLength) throw new EnvelopeRefused(`${who} needs a DataHash of ${hashLength} bytes`)
  if (!(await isPublicKey(signature.PublicKeyJwkBase64Url)))
    throw new EnvelopeRefused(`${who} needs a public key on ${curve} as a base64url JWK, the curve of ${es384}`)
}

function readIdentity(value: unknown, where: string): string {
  if (typeof value === 'string' && isIdentity(value)) return value

  throw new EnvelopeRefused(`${where} has to be an identity: a domain name in lower case`)
}

class Members {
  private readonly members: Record<string, unknown>
  private readonly where: string

  constructor(value: unknown, where: string, known: string[]) {
    if (typeof value !== 'object' || value === null || Array.isArray(value))
      throw new EnvelopeRefused(`${where} has to be an object`)

    this.members = value as Record<string, unknown>
    this.where = where

    const unknown = Object.keys(value)
      .sort()
      .find((name) => !known.includes(name))
    if (unknown !== undefined)
      throw new EnvelopeRefused(`${where} has the member ${unknown}, which this version of the format does not know`)
  }

  has(name: string): boolean {
    return Object.hasOwn(this.members, name)
  }

  value(name: string): unknown {
    if (!this.has(name)) throw new EnvelopeRefused(`${this.where} has no ${name}`)
    return this.members[name]
  }

  text(name: string): string {
    const value = this.value(name)
    if (typeof value !== 'string') throw new EnvelopeRefused(`${this.where}.${name} has to be text`)
    return value
  }

  optionalText(name: string): string | undefined {
    return this.has(name) ? this.text(name) : undefined
  }

  number(name: string): number {
    const value = this.value(name)
    if (typeof value !== 'number') throw new EnvelopeRefused(`${this.where}.${name} has to be a whole number`)
    return value
  }

  version(): typeof currentVersion {
    const version = this.number('Version')
    if (version !== currentVersion)
      throw new EnvelopeRefused(`${this.where} has the version ${version}; the one known is ${currentVersion}`)
    return currentVersion
  }

  time(name: string): string {
    const value = this.value(name)
    if (typeof value === 'string' && readTime(value) !== undefined) return value

    throw new EnvelopeRefused(`${this.where}.${name} has to be a time in UTC to the second, written as text like ${timeExample}`)
  }

  list(name: string): unknown[] {
    const value = this.value(name)
    if (!Array.isArray(value)) throw new EnvelopeRefused(`${this.where}.${name} has to be a list`)
    return value
  }

  optionalList(name: string): unknown[] | undefined {
    return this.has(name) ? this.list(name) : undefined
  }

  optionalObject(name: string): JsonObject | undefined {
    if (!this.has(name)) return undefined

    const value = this.value(name)
    if (typeof value !== 'object' || value === null || Array.isArray(value))
      throw new EnvelopeRefused(`${this.where}.${name} has to be an object`)
    return value as JsonObject
  }

  base64(name: string): string {
    const text = this.text(name)
    if (!decodeBase64(text)) throw new EnvelopeRefused(`${this.where}.${name} has to be standard base64 with padding`)
    return text
  }

  identity(name: string): string {
    return readIdentity(this.text(name), `${this.where}.${name}`)
  }
}
