import { isHeld } from '../check/checkContract'
import type { SignedEnvelope } from '../envelope'
import type { ContractReader } from '../files/readPayload'
import { NotDone, NotTheDocument } from '../files/refusal'
import type { OpenedContract } from './openContract'

// What may be signed of a contract as it is on the screen: its envelope, once every document was read and is what that holds.
// They may be 500 MB: nothing is read when something else is wrong, and nothing more after the first that is another
export async function readyToSign({ envelope, documents, files, notTrusted }: OpenedContract, reader: ContractReader): Promise<SignedEnvelope> {
  if (!envelope || notTrusted) throw new NotDone(notTrusted ?? 'There is nothing to sign.')
  if (!documents) throw new NotDone('The documents are still on their way.')
  for (const file of files) if (!(await isHeld(file, reader))) throw new NotTheDocument(file)
  return envelope
}
