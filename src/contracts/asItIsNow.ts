import { getPublicSigningKey } from '@homebase-id/js-lib/auth'
import { clientFor } from '../auth/auth'
import { askForKey } from '../check/checkEnvelope'
import type { Envelope, EnvelopeSignature, SignedEnvelope } from '../envelope'
import { isNotRead, signedBy, withdrawnBy, type Answer } from '../files/answerFile'
import type { Contract } from '../files/contractFile'
import { contractReader, readContract, readOwnAnswers } from '../files/drive'
import { ContractChanged, NotDone } from '../files/refusal'
import { openContract, type OpenedContract } from './openContract'
import { standingOf } from './standing'

// The contract as it is by now, and what the reader answered: what is on the screen was read before, and other tabs, devices and
// its organizer go on meanwhile. Whoever calls these has the turn (inTurn)

// again: those who have to sign again, which the contract does not say itself
export async function asItIsNow(identity: string, read: Contract, again: string[] = []) {
  const client = clientFor(identity)
  const [contract, answers] = await Promise.all([readContract(client, read), readOwnAnswers(client, read)])
  if (!contract) throw new NotDone('It is not among your contracts any more.')
  const opened = await openContract(contract, contractReader(client, contract), identity, signedBy(identity, contract, answers))
  const known = { ...opened.known, signed: opened.known.signed.filter((signer) => !again.includes(signer)) }
  return { contract, answers, opened, known, standing: standingOf(known, identity, answers) }
}

// The same, when it can still be answered: also by who signed and withdrew, with what says that they did
export async function toAnswerNow(identity: string, read: Contract): Promise<{ contract: Contract; opened: OpenedContract; withdrawn: Answer[] }> {
  const { contract, answers, opened } = await asItIsNow(identity, read)
  const kept = signedBy(identity, contract, answers)
  const withdrawn = withdrawnBy(identity, contract, answers) ? answers.filter((one) => one.answer === 'withdrawn') : []
  if (kept && !withdrawn.length && !(await isOld(kept.signature as EnvelopeSignature | undefined))) throw new ContractChanged('You have signed already.')
  if (contract.cancelled) throw new ContractChanged(`${contract.from} cancelled it in the meantime.`)
  if (opened.known.closed) throw new ContractChanged(`${contract.from} closed it in the meantime.`)
  return { contract, opened, withdrawn }
}

// With another key than the reader publishes now: that does not count, and they sign again
const isOld = async (signature: EnvelopeSignature | undefined): Promise<boolean> => !!signature && (await askForKey(getPublicSigningKey, signature)).is === 'another'

// Right before a signature is made: that it is over what the reader was shown, whatever signatures came to it since
export async function toSignNow(identity: string, read: Contract, { dataHash }: OpenedContract): Promise<{ contract: Contract; envelope: SignedEnvelope; withdrawn: Answer[] }> {
  const { contract, opened: now, withdrawn } = await toAnswerNow(identity, read)
  if (now.notTrusted || now.known.organizerDid || now.dataHash !== dataHash) throw new ContractChanged(`${contract.from} changed it in the meantime.`)
  const theirs = now.envelope!.Signatures.find((signature) => signature.Identity === identity)
  if (theirs && !withdrawn.length && !(await isOld(theirs))) throw new ContractChanged('You have signed already.')
  return { contract, envelope: now.envelope!, withdrawn }
}

// What the reader signed, and can take back until it is closed: also when its organizer cancelled it, removed it or changed it since
export async function toWithdrawNow(identity: string, read: Contract): Promise<Envelope> {
  const client = clientFor(identity)
  const [now, answers] = await Promise.all([readContract(client, read), readOwnAnswers(client, read)])
  const kept = signedBy(identity, read, answers)
  if (withdrawnBy(identity, read, answers)) throw new ContractChanged('You have withdrawn your signature already.')
  if (isNotRead(kept)) throw new NotDone("What you signed can't be read now.")
  const contract: Contract = now ?? { ...read, organizerDid: 'removed' }
  const { envelope, notTrusted, known } = await openContract(contract, contractReader(client, contract), identity, kept)
  if (!envelope || notTrusted) throw new NotDone(notTrusted ?? 'There is nothing to withdraw.')
  if (known.closed) throw new ContractChanged(`${read.from} closed it in the meantime.`)
  if (!kept && !envelope.Signatures.some((one) => one.Identity === identity)) throw new ContractChanged('You have not signed it.')
  return envelope.Envelope
}
