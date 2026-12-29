import { getPublicSigningKey } from '@homebase-id/js-lib/auth'
import { clientFor } from '../auth/auth'
import { askForKey } from '../check/checkEnvelope'
import type { Envelope, EnvelopeSignature, SignedEnvelope } from '../envelope'
import { readTime } from '../envelope/time'
import { allSignedBy, isNotRead, lastAnswerOf, signedBy, withdrawnBy, type Answer } from '../files/answerFile'
import type { Contract } from '../files/contractFile'
import { contractReader, readContract, readOwnAnswers, readWithdrawal } from '../files/drive'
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
  const opened = await openContract(contract, contractReader(client, contract), identity, answers)
  const known = { ...opened.known, signed: opened.known.signed.filter((signer) => !again.includes(signer)) }
  return { contract, answers, opened, known, standing: standingOf(known, identity, answers) }
}

// The same, when it can still be answered: also by who signed and withdrew, with what says that they did
export async function toAnswerNow(identity: string, read: Contract): Promise<{ contract: Contract; opened: OpenedContract; answers: Answer[]; withdrawn: Answer[] }> {
  const { contract, answers, opened } = await asItIsNow(identity, read)
  const kept = signedBy(identity, contract, answers)
  const withdrawn = withdrawnBy(identity, contract, answers) ? answers.filter((one) => one.answer === 'withdrawn') : []
  if (kept && !withdrawn.length && !(await isOld(kept.signature as EnvelopeSignature | undefined))) throw new ContractChanged('You have signed already.')
  if (contract.cancelled) throw new ContractChanged(`${contract.from} cancelled it in the meantime.`)
  if (opened.known.closed) throw new ContractChanged(`${contract.from} closed it in the meantime.`)
  return { contract, opened, answers, withdrawn }
}

// With another key than the reader publishes now: that does not count, and they sign again
const isOld = async (signature: EnvelopeSignature | undefined): Promise<boolean> => !!signature && (await askForKey(getPublicSigningKey, signature)).is === 'another'

// What somebody does next is dated after what they did before, whatever the clock of this device says: by these times the organizer's app
// knows which of it counts
const after = (times: string[]): Date => new Date(Math.max(Date.now(), ...times.map((time) => (readTime(time)! + 1) * 1000)))

// When they signed, by their own answers. The organizer has none of these, and who installed the app anew has none any more: for them it is what is in the contract
const signedAt = (identity: string, contract: Contract, answers: Answer[], { Signatures: signatures }: SignedEnvelope): string[] => {
  const own = allSignedBy(identity, contract, answers).flatMap(({ signature }) => (signature ? [signature as EnvelopeSignature] : []))
  return (own.length ? own : signatures.filter((one) => one.Identity === identity)).map((one) => one.TimeStamp)
}

// Right before a signature is made: that it is over what the reader was shown, whatever signatures came to it since. With the time to sign it with
export async function toSignNow(identity: string, read: Contract, { dataHash }: OpenedContract): Promise<{ contract: Contract; envelope: SignedEnvelope; withdrawn: Answer[]; time: Date }> {
  const { contract, opened: now, answers, withdrawn } = await toAnswerNow(identity, read)
  if (now.notTrusted || now.known.organizerDid || now.dataHash !== dataHash) throw new ContractChanged(`${contract.from} changed it in the meantime.`)
  const theirs = now.envelope!.Signatures.find((signature) => signature.Identity === identity)
  if (theirs && !withdrawn.length && !(await isOld(theirs))) throw new ContractChanged('You have signed already.')
  const envelope = now.envelope!
  const last = lastAnswerOf(identity, contract, answers.filter((one) => one.answer === 'withdrawn'))
  const withdrawnAt = last ? [(await readWithdrawal(clientFor(identity), last)).Signatures[0].TimeStamp] : []
  return { contract, envelope, withdrawn, time: after([envelope.Envelope.TimeStamp, ...signedAt(identity, contract, answers, envelope), ...withdrawnAt]) }
}

// What the reader signed, and can take back until it is closed: also when its organizer cancelled it, removed it or changed it since. With the
// time to do it with
export async function toWithdrawNow(identity: string, read: Contract): Promise<{ envelope: Envelope; time: Date }> {
  const client = clientFor(identity)
  const [now, answers] = await Promise.all([readContract(client, read), readOwnAnswers(client, read)])
  const kept = signedBy(identity, read, answers)
  if (withdrawnBy(identity, read, answers)) throw new ContractChanged('You have withdrawn your signature already.')
  if (isNotRead(kept)) throw new NotDone("What you signed can't be read now.")
  const contract: Contract = now ?? { ...read, organizerDid: 'removed' }
  const { envelope, notTrusted, known } = await openContract(contract, contractReader(client, contract), identity, answers)
  if (!envelope || notTrusted) throw new NotDone(notTrusted ?? 'There is nothing to withdraw.')
  if (known.closed) throw new ContractChanged(`${read.from} closed it in the meantime.`)
  if (!kept && !envelope.Signatures.some((one) => one.Identity === identity)) throw new ContractChanged('You have not signed it.')
  return { envelope: envelope.Envelope, time: after(signedAt(identity, contract, answers, envelope)) }
}
