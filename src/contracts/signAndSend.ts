import { closeEnvelope, createEnvelope, signEnvelope, type EnvelopeContent, type Signer } from '../envelope'
import { contentInPieces } from '../files/contentInPieces'
import { contractUpload, storedEnvelope, type About } from '../files/contractFile'
import { documentsUpload, fileContentType } from '../files/documentsFile'
import type { ContractUpload } from '../files/drive'
import { encryptPayload, type EncryptedPayload } from '../files/encryptPayload'
import { newKey } from '../files/ownFile'

export interface NewContract {
  title: string
  message: string
  deadline?: string // in the format's spelling of a time
  signers: string[]
  files: File[]
  replaces?: About['replaces']
}

export const isAlone = ({ signers }: Pick<NewContract, 'signers'>, organizer: string) => signers.length === 1 && signers[0] === organizer

export type SendingStep = { is: 'encrypting'; name: string } | { is: 'signing' } | { is: 'storing' }

export const contractType = 'contract'
// Everybody signs this: nobody is bound by their signature while another can still say no
export const takesEffect =
  'This contract takes effect only when everyone on the list has signed and it has been closed. Until then, anyone may withdraw their signature.'

// Without a signer the envelope carries no signature yet: the organizer is not one of the signers. What is signed is the
// plain bytes of the files, the signers, the title, the deadline, when it takes effect and the unique id of the contract. The message, and which
// contract this one replaces, lie beside the envelope. The documents and the contract are a file each, with a key each
export async function signAndSend<Stored>(
  { title, message, deadline, signers, files, replaces }: NewContract,
  organizer: string,
  signer: Signer | undefined,
  store: (upload: ContractUpload) => Promise<Stored>,
  show: (step: SendingStep) => void = () => {},
): Promise<Stored> {
  const [documentsKey, contractKey] = [newKey(), newKey()]
  const uniqueId = crypto.randomUUID()

  const contents: EnvelopeContent[] = []
  const documents: EncryptedPayload[] = []
  for (const file of files) {
    show({ is: 'encrypting', name: file.name })
    const content = contentInPieces(file.name)
    documents.push(await encryptPayload(file, documentsKey, fileContentType, content.add))
    contents.push(content.content())
  }

  const additionalInfo = { title, organizer, contractId: uniqueId, takesEffect, ...(deadline !== undefined && { deadline }) }
  let envelope = createEnvelope({ type: contractType, contents, signers, additionalInfo })
  if (signer) {
    show({ is: 'signing' })
    envelope = await signEnvelope(envelope, signer)
    // Who is alone on it waits for nobody. That the key is theirs was asked before (organizeContract.ts)
    if (isAlone({ signers }, organizer)) envelope = await closeEnvelope(envelope, signer, async () => signer.publicKeyJwk)
  }
  const toStore = await storedEnvelope(envelope, contractKey)

  show({ is: 'storing' })
  const about = { title, message, deadline, signers, replaces }
  return store({
    documents: documentsUpload(documentsKey, uniqueId, documents),
    contract: contractUpload(contractKey, uniqueId, about, files, toStore),
  })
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
