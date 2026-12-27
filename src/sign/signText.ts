import { contentFromBytes, createEnvelope, signEnvelope, type SignedEnvelope, type Signer } from '../envelope'

// One content, the text as UTF-8, and one signature: the text and the key go nowhere
export async function signText(text: string, signer: Signer): Promise<SignedEnvelope> {
  const content = await contentFromBytes('text', new TextEncoder().encode(text))
  return signEnvelope(createEnvelope({ type: 'document', subType: 'text', contents: [content] }), signer)
}

export const envelopeAsJson = (signed: SignedEnvelope) => JSON.stringify(signed, null, 2)
