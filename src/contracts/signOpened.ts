import { isHeld, notStored } from '../check/checkContract'
import { signEnvelope, type SignedEnvelope, type Signer } from '../envelope'
import type { Documents } from '../files/documentsFile'
import type { ContractReader } from '../files/readPayload'
import { NotDone, NotTheDocument } from '../files/refusal'
import { oneLine } from '../people/name'

// What is on the screen
export interface ToSign {
  envelope: SignedEnvelope
  documents?: Documents // none while they are still on their way
}

// Signs the envelope that is on the screen, after reading every file and finding each to be what the envelope holds. The
// files may be 500 MB: nothing is read when one of them did not come, and nothing more after the first that is another
export async function signOpened({ envelope, documents }: ToSign, reader: ContractReader, signer: Signer): Promise<SignedEnvelope> {
  if (!documents) throw new NotDone('The documents are still on their way.')
  const { Contents: contents } = envelope.Envelope
  const [missing] = notStored(contents, documents.files)
  if (missing !== undefined) throw new NotDone(`The contract names the file ${oneLine(missing)}, which did not come with it.`)
  for (const file of documents.files)
    if (!(await isHeld(contents, file, reader))) throw new NotTheDocument(file)
  return signEnvelope(envelope, signer)
}
