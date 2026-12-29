import { clientFor } from '../auth/auth'
import { askSigner, signerAnswerInWords } from '../connections/signers'
import { signEnvelope, withoutSignatureOf, type SignedEnvelope, type Signer } from '../envelope'
import type { Contract } from '../files/contractFile'
import { documentsKept } from '../files/documentsFile'
import { contractReader, findDocuments, keep, storeAnswer } from '../files/drive'
import { ContractChanged, NotDone } from '../files/refusal'
import { checkOwnKey } from '../sign/ownKey'
import { toAnswerNow, toSignNow } from './asItIsNow'
import { inTurn } from './inTurn'
import { withDocuments, type OpenedContract } from './openContract'
import { readyToSign } from './readyToSign'

// What somebody who was asked to sign does, as the identity on the screen: sign or decline. The answer goes to the
// organizer. The sign-in is looked at again after each long wait: another tab may have signed in as somebody else, whose
// keys the browser then holds

export async function signContract(identity: string, contract: Contract, opened: OpenedContract, signer: Signer): Promise<void> {
  await checkOwnKey(signer)
  // Before the files are read: they may be 500 MB
  const theirKey = await keyOfOrganizer(identity, contract)
  const shown = await readAndKept(identity, contract, opened)
  await inTurn(async () => {
    await toSignNow(identity, contract, opened)
    const envelope = await signEnvelope(withoutSignatureOf(shown, identity), signer)
    const signature = envelope.Signatures.find((one) => one.Identity === identity)!
    await storeAnswer(clientFor(identity), contract, { answer: 'signed', signature, envelope, message: contract.message || undefined }, theirKey)
  })
}

// The documents become the signer's own before they sign: until then the organizer can change them, or take them away. When
// that was done while they were read they are read again, once
async function readAndKept(identity: string, contract: Contract, opened: OpenedContract, isAgain = false): Promise<SignedEnvelope> {
  const envelope = await readyToSign(opened, contractReader(clientFor(identity), contract, opened.documents))
  try {
    await keep(clientFor(identity), opened.documents!, documentsKept(contract.uniqueId, opened.documents!))
    return envelope
  } catch (e) {
    if (isAgain || !(e instanceof ContractChanged)) throw e
    return readAndKept(identity, contract, withDocuments(opened, await findDocuments(clientFor(identity), contract)), true)
  }
}

export async function declineContract(identity: string, contract: Contract, note: string): Promise<void> {
  const theirKey = await keyOfOrganizer(identity, contract)
  await inTurn(async () => {
    await toAnswerNow(identity, contract)
    await storeAnswer(clientFor(identity), contract, { answer: 'declined', note: note.trim() || undefined }, theirKey)
  })
}

// That of their drive, which an answer is sealed to
async function keyOfOrganizer(identity: string, { from }: Contract): Promise<string> {
  const organizer = await askSigner(clientFor(identity), from)
  if (organizer.is !== 'ready') throw new NotDone(`${from} ${signerAnswerInWords(organizer)}.`)
  return organizer.publicKeyJwk
}
