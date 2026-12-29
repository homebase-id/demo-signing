import { compareFiles } from '../check/checkContract'
import { signEnvelope, type SignedEnvelope, type Signer } from '../envelope'
import type { Contract } from '../files/contractFile'
import type { ContractReader } from '../files/readPayload'

// The message says which file and why, for the person
export class FilesNotAsNamed extends Error {}

// Signs the envelope that is on the screen, after reading every file and finding each to be what the envelope holds
export async function signOpened(contract: Contract, envelope: SignedEnvelope, reader: ContractReader, signer: Signer): Promise<SignedEnvelope> {
  const files = await compareFiles(envelope.Envelope.Contents, contract.files, reader)
  const wrong = files.find((file) => file.answer !== 'held')
  if (wrong)
    throw new FilesNotAsNamed(
      wrong.answer === 'not stored'
        ? `The contract names the file ${wrong.name}, which did not come with it.`
        : `The file ${wrong.name} is not the one the contract names.`,
    )
  return signEnvelope(envelope, signer)
}
