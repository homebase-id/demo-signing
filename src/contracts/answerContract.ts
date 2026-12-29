import { clientFor } from '../auth/auth'
import { askSigner, signerAnswerInWords } from '../connections/signers'
import type { Signer } from '../envelope'
import type { AnswerContent } from '../files/answerFile'
import type { Contract } from '../files/contractFile'
import { contractReader, readContract, storeAnswer } from '../files/drive'
import { NotDone } from '../files/refusal'
import { inTurn } from './inTurn'
import { signOpened, type ToSign } from './signOpened'

// What somebody who was asked to sign does, as the identity on the screen: sign or decline. The answer goes to the
// organizer. The sign-in is looked at again after each long wait: another tab may have signed in as somebody else, whose
// keys the browser then holds

export const signContract = (identity: string, contract: Contract, opened: ToSign, signer: Signer): Promise<void> =>
  sendAnswer(identity, contract, async () => {
    const { Signatures: signatures } = await signOpened(opened, contractReader(clientFor(identity), contract, opened.documents), signer)
    return { answer: 'signed', signature: signatures.find((signature) => signature.Identity === identity)! }
  })

export const declineContract = (identity: string, contract: Contract, note: string): Promise<void> =>
  sendAnswer(identity, contract, async () => ({ answer: 'declined', note: note.trim() || undefined }))

// Whether the organizer can be sent to is asked before the answer is made: the files that are read for it may be 500 MB
async function sendAnswer(identity: string, contract: Contract, make: () => Promise<AnswerContent>): Promise<void> {
  const organizer = await askSigner(clientFor(identity), contract.from)
  if (organizer.is !== 'ready') throw new NotDone(`${contract.from} ${signerAnswerInWords(organizer)}.`)
  const content = await make()
  // By then it may be gone: a later version of it was rejected (rejectContract.ts), which nothing that is signed ever is
  await inTurn(async () => {
    if (!(await readContract(clientFor(identity), contract))) throw new NotDone('It is not among your contracts any more.')
    await storeAnswer(clientFor(identity), contract, content, organizer.publicKeyJwk)
  })
}
