import { getPublicSigningKey } from '@homebase-id/js-lib/auth'
import { clientFor } from '../auth/auth'
import { askSigner, keysOf, signerAnswerInWords } from '../connections/signers'
import type { SignedEnvelope, Signer } from '../envelope'
import type { AnswerContent } from '../files/answerFile'
import type { Contract } from '../files/contractFile'
import { changeContract, contractReader, deleteAnswer, storeAnswer } from '../files/drive'
import { NotSent } from '../files/refusal'
import { inTurn } from './inTurn'
import { signOpened } from './signOpened'
import type { Steps } from './takeAnswersIn'

// Signing and declining, as the identity on the screen. The sign-in is looked at again after each long wait: another tab
// may have signed in as somebody else, whose keys the browser then holds

// The signature of the organizer goes straight into the contract, that of anybody else to the organizer. Gives those the
// changed contract is not sent to
export async function signContract(identity: string, contract: Contract, envelope: SignedEnvelope, signer: Signer): Promise<string[]> {
  const sign = () => signOpened(contract, envelope, contractReader(clientFor(identity), contract), signer)
  if (contract.from === identity) {
    const signed = await sign()
    return inTurn(() => storeSigned(identity, contract, signed))
  }
  await sendAnswer(identity, contract, async () => {
    const { Signatures: signatures } = await sign()
    return { answer: 'signed', signature: signatures.find((signature) => signature.Identity === identity)! }
  })
  return []
}

export const declineContract = (identity: string, contract: Contract, note: string): Promise<void> =>
  sendAnswer(identity, contract, async () => ({ answer: 'declined', note: note.trim() || undefined }))

// Whether the organizer can be sent to is asked before the answer is made: the files that are read for it may be 500 MB
async function sendAnswer(identity: string, contract: Contract, make: () => Promise<AnswerContent>): Promise<void> {
  const organizer = await askSigner(clientFor(identity), contract.from)
  if (organizer.is !== 'ready') throw new NotSent(`${contract.from} ${signerAnswerInWords(organizer)}.`)
  const content = await make()
  await storeAnswer(clientFor(identity), contract, content, organizer.publicKeyJwk)
}

async function storeSigned(identity: string, contract: Contract, signed: SignedEnvelope): Promise<string[]> {
  const others = (signed.Envelope.Signers ?? []).filter((signer) => signer !== identity)
  const sendTo = await keysOf(clientFor(identity), others)
  return changeContract(clientFor(identity), contract, signed, sendTo)
}

// What the organizer's app does with the answers, at their identity
export const stepsFor = (identity: string): Steps => ({
  envelopeOf: (contract) => contractReader(clientFor(identity), contract).envelope(),
  publishedKeyOf: getPublicSigningKey,
  store: (contract, signed) => storeSigned(identity, contract, signed),
  remove: (answer) => deleteAnswer(clientFor(identity), answer),
})
