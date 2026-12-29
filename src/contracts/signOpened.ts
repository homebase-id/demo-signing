import { compareFiles } from '../check/checkContract'
import { signEnvelope, type SignedEnvelope, type Signer } from '../envelope'
import type { Documents } from '../files/documentsFile'
import type { ContractReader } from '../files/readPayload'

// The message says which file and why, for the person
export class FilesNotAsNamed extends Error {}

// What is on the screen
export interface ToSign {
  envelope: SignedEnvelope
  documents?: Documents // none while they are still on their way
}

// Signs the envelope that is on the screen, after reading every file and finding each to be what the envelope holds
export async function signOpened({ envelope, documents }: ToSign, reader: ContractReader, signer: Signer): Promise<SignedEnvelope> {
  if (!documents) throw new FilesNotAsNamed('The documents are still on their way.')
  const files = await compareFiles(envelope.Envelope.Contents, documents.files, reader)
  const wrong = files.find((file) => file.answer !== 'held')
  if (wrong)
    throw new FilesNotAsNamed(
      wrong.answer === 'not stored'
        ? `The contract names the file ${wrong.name}, which did not come with it.`
        : `The file ${wrong.name} is not the one the contract names.`,
    )
  return signEnvelope(envelope, signer)
}
