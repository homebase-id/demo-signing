import type { JsonObject } from './canonicalJson'

// The members of the JSON document, as the format names them

export interface EnvelopeContent {
  Name: string
  ContentHash: string // base64 of 32 bytes: the SHA-256 of the nonce followed by the content's bytes
  ContentHashAlgorithm: 'SHA-256'
  ContentLength: number
  ContentNonce: string // base64 of 32 bytes
}

export interface Envelope {
  Version: 1
  EnvelopeType: string
  EnvelopeSubType?: string
  TimeStamp: string // 2026-12-26T14:16:54Z
  Contents: EnvelopeContent[]
  Signers?: string[]
  AdditionalInfo?: JsonObject
}

// A signature and a notarius' closure have the same members
export interface EnvelopeSignature {
  Version: 1
  DataHash: string // base64 of 32 bytes: the SHA-256 of what is covered
  DataHashAlgorithm: 'SHA-256'
  Identity: string
  PublicKeyJwkBase64Url: string // base64url of the JWK's text
  TimeStamp: string
  SignatureAlgorithm: 'ES384'
  Role?: string
  Signature: string // base64 of the raw signature, 96 bytes
}

export interface SignedEnvelope {
  Envelope: Envelope
  Signatures: EnvelopeSignature[] // by TimeStamp, then by Identity
  NotariusPublicus: EnvelopeSignature[] // the closures, in the order they were made
}
