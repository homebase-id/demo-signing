import { contentFromBytes, createEnvelope, signEnvelope, type SignedEnvelope } from '../envelope'

// The app's signing key as the signing needs it: its own public half, and a function that signs with it
export interface TextSigningKey {
  publicKeyJwk: string
  sign: (bytes: Uint8Array) => Promise<Uint8Array>
}

// One content, the text as UTF-8, and one signature: the text and the key go nowhere
export async function signText(text: string, identity: string, key: TextSigningKey): Promise<SignedEnvelope> {
  const content = await contentFromBytes('text', new TextEncoder().encode(text))
  const envelope = createEnvelope({ type: 'document', subType: 'text', contents: [content] })
  return signEnvelope(envelope, { identity, publicKeyJwk: key.publicKeyJwk, sign: key.sign })
}

export const envelopeAsJson = (signed: SignedEnvelope) => JSON.stringify(signed, null, 2)
