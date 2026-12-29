// The format is SPEC.md of Odin.Signatures in odin-core; ./vectors are its test vectors

export { canonicalJson, canonicalJsonBytes, parseJson, type JsonObject, type JsonValue } from './canonicalJson'
export {
  addSignature,
  closeEnvelope,
  contentFromBytes,
  contentFromHash,
  contentMatches,
  createEnvelope,
  signEnvelope,
  withoutSignatureOf,
  type NewEnvelope,
  type Signer,
} from './build'
export {
  carriesKey,
  checkIntact,
  checkKeysConfirmed,
  clockToleranceSeconds,
  dataHashOf,
  type CurrentKeyOf,
  type IntactResult,
  type KeysResult,
} from './check'
export { bytesOf, envelopeAsJson, maxClosures, nonceLength, readSignedEnvelope, writeSignedEnvelope } from './read'
export { EnvelopeRefused } from './refused'
export type { Envelope, EnvelopeContent, EnvelopeSignature, SignedEnvelope } from './types'
