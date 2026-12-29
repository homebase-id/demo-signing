import { createEnvelope, signEnvelope, type EnvelopeContent, type Signer } from '../envelope'
import { contentInPieces } from '../files/contentInPieces'
import { contractUpload, envelopeContentType, type About } from '../files/contractFile'
import { documentsUpload, fileContentType } from '../files/documentsFile'
import type { ContractUpload } from '../files/drive'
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
// beside the envelope. The documents and the contract are a file each, with a key each
export async function signAndSend<Stored>(
  { title, message, deadline, signers, files, replaces }: NewContract,
  organizer: string,
  signer: Signer | undefined,
  store: (upload: ContractUpload) => Promise<Stored>,
  show: (step: SendingStep) => void = () => {},
): Promise<Stored> {
  const [documentsKey, contractKey] = [newKey(), newKey()]

  const contents: EnvelopeContent[] = []
  const documents: EncryptedPayload[] = []
  for (const file of files) {
    show({ is: 'encrypting', name: file.name })
    const content = contentInPieces(file.name)
    documents.push(await encryptPayload(file, documentsKey, fileContentType, content.add))
    contents.push(content.content())
  }

  const additionalInfo = { title, organizer, ...(deadline !== undefined && { deadline }) }
  let envelope = createEnvelope({ type: contractType, contents, signers, additionalInfo })
  if (signer) {
    show({ is: 'signing' })
    envelope = await signEnvelope(envelope, signer)
  }
  const signed = envelope.Signatures.map((signature) => signature.Identity)
  const encryptedEnvelope = await encryptPayload(new Blob([envelopeAsJson(envelope)]), contractKey, envelopeContentType)

  show({ is: 'storing' })
  const about = { title, message, deadline, signers, signed, replaces }
  const uniqueId = crypto.randomUUID()
  return store({
    documents: documentsUpload(documentsKey, uniqueId, documents),
    contract: contractUpload(contractKey, uniqueId, about, files, encryptedEnvelope),
  })
}

const newKey = () => crypto.getRandomValues(new Uint8Array(16))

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
