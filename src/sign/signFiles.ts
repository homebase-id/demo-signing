import { createEnvelope, signEnvelope, type EnvelopeContent, type SignedEnvelope, type Signer } from '../envelope'
import { contentInPieces } from '../files/contentInPieces'
import { encryptPayload, type EncryptedPayload } from '../files/encryptPayload'
import { envelopeContentType, fileContentType, signingUpload, type SigningUpload } from '../files/storedSigning'
import { envelopeAsJson } from './signText'

// What is going on, for the one line the screen shows meanwhile
export type SigningStep = { is: 'encrypting'; name: string } | { is: 'signing' } | { is: 'storing' }

/**
 * One envelope with a content for each file, named by the file's name, and one signature over it; then the
 * files and the envelope are stored as the payloads of one uploaded file. What is signed is the plain bytes.
 * Each file is read once: every piece goes into the envelope's hash and into the payload's encryption.
 * The files leave the browser encrypted; the signing key does not leave it.
 */
export async function signAndStore(
  files: File[],
  signer: Signer,
  store: (upload: SigningUpload) => Promise<void>,
  show: (step: SigningStep) => void = () => {},
): Promise<SignedEnvelope> {
  const fileKey = crypto.getRandomValues(new Uint8Array(16))

  const contents: EnvelopeContent[] = []
  const payloads: { file: File; payload: EncryptedPayload }[] = []
  for (const file of files) {
    show({ is: 'encrypting', name: file.name })
    const content = contentInPieces(file.name)
    payloads.push({ file, payload: await encryptPayload(file, fileKey, fileContentType, content.add) })
    contents.push(content.content())
  }

  show({ is: 'signing' })
  const signed = await signEnvelope(createEnvelope({ type: 'document', subType: 'files', contents }), signer)
  // Stored as it is shown, with the files it lists; it does not list itself
  const envelope = await encryptPayload(new Blob([envelopeAsJson(signed)]), fileKey, envelopeContentType)

  show({ is: 'storing' })
  await store(signingUpload(fileKey, payloads, envelope))
  return signed
}

export function stepInWords(step: SigningStep, identity: string): string {
  switch (step.is) {
    case 'encrypting':
      return `Reading and encrypting ${step.name}…`
    case 'signing':
      return 'Signing…'
    case 'storing':
      return `Storing in ${identity}…`
  }
}
