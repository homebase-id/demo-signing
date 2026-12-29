import { createEnvelope, signEnvelope, type EnvelopeContent, type Signer } from '../envelope'
import { contentInPieces } from '../files/contentInPieces'
import { contractUpload, envelopeContentType, fileContentType, type About, type ContractUpload } from '../files/contractFile'
import { encryptPayload, type EncryptedPayload } from '../files/encryptPayload'
import { envelopeAsJson } from '../sign/signText'

export interface NewContract {
  title: string
  message: string
  deadline?: string // in the format's spelling of a time
  signers: string[]
  files: File[]
  replaces?: About['replaces']
}

export type SendingStep = { is: 'encrypting'; name: string } | { is: 'signing' } | { is: 'storing' }

export const contractType = 'contract'

// Without a signer the envelope carries no signature yet: the organizer is not one of the signers. What is signed is the
// plain bytes of the files, the signers, the title and the deadline. The message, and which contract this one replaces, lie
// beside the envelope
export async function signAndSend<Stored>(
  { title, message, deadline, signers, files, replaces }: NewContract,
  organizer: string,
  signer: Signer | undefined,
  store: (upload: ContractUpload) => Promise<Stored>,
  show: (step: SendingStep) => void = () => {},
): Promise<Stored> {
  const fileKey = crypto.getRandomValues(new Uint8Array(16))

  const contents: EnvelopeContent[] = []
  const payloads: { file: File; payload: EncryptedPayload }[] = []
  for (const file of files) {
    show({ is: 'encrypting', name: file.name })
    const content = contentInPieces(file.name)
    payloads.push({ file, payload: await encryptPayload(file, fileKey, fileContentType, content.add) })
    contents.push(content.content())
  }

  const additionalInfo = { title, organizer, ...(deadline !== undefined && { deadline }) }
  let envelope = createEnvelope({ type: contractType, contents, signers, additionalInfo })
  if (signer) {
    show({ is: 'signing' })
    envelope = await signEnvelope(envelope, signer)
  }
  const signed = envelope.Signatures.map((signature) => signature.Identity)
  const encryptedEnvelope = await encryptPayload(new Blob([envelopeAsJson(envelope)]), fileKey, envelopeContentType)

  show({ is: 'storing' })
  const about = { title, message, deadline, signers, signed, replaces }
  return store(contractUpload(fileKey, crypto.randomUUID(), about, payloads, encryptedEnvelope))
}

export function stepInWords(step: SendingStep, organizer: string): string {
  switch (step.is) {
    case 'encrypting':
      return `Reading and encrypting ${step.name}…`
    case 'signing':
      return 'Signing…'
    case 'storing':
      return `Storing in ${organizer}…`
  }
}
