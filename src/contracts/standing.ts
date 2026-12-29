import { stringGuidsEqual } from '@homebase-id/js-lib/helpers'
import type { SignatureIs } from '../check/checkEnvelope'
import { isAnswerTo, lastAnswerOf, type Answer } from '../files/answerFile'
import type { Contract } from '../files/contractFile'
import { isPast } from './deadline'

// How a contract stands for the reader, and what they may do with it: worked out here and nowhere else

// What it goes by: for the list its content, for one that is opened its envelope, but for the cancel, which is not in there
export type Known = Pick<Contract, 'uniqueId' | 'from' | 'signers' | 'signed' | 'deadline' | 'cancelled'> & {
  notTrusted?: string
  // What the list does not know:
  documentsMissing?: boolean // they are still on their way
  documentsAnother?: boolean // one of them is not what the envelope holds
  dataHash?: string // what a signature on this envelope covers
  signatures?: Record<string, SignatureIs> // of those who signed. In the list that they did is the organizer's word
}

// How it stands with one of the signers, as far as the reader is told
export interface SignerStanding {
  identity: string
  // checking, not checked and not theirs: there is a signature in their name, and whose it is they have not said, or said no.
  // Not understood: it is given as something else than a signer. Not added: by the organizer, to the contract
  is: 'signed' | Exclude<SignatureIs, 'theirs'> | 'signed, not added' | 'declined' | 'not signed'
  note?: string // with a decline
}

export interface Standing {
  is: 'waiting for you' | 'waiting for others' | 'signed' | 'cancelled'
  waits: boolean // for anybody
  overdue: boolean
  signers: SignerStanding[]
  signatures: SignatureIs // of all that are in it together
  answered?: Answer['answer'] // what the reader answered, while the contract still waits for their signature
  saidSigned: boolean // the organizer says that the reader signed, and the reader did not: known in the list only
  signedAnother: boolean // what the reader signed is not this one: the organizer changed it since, and it waits for them again
  youSigned: boolean // also when the organizer has not added the signature
  declined: string[] // who did, of those it waits for. For the organizer: nobody else is told
  may: { sign: boolean; decline: boolean; remind: boolean; cancel: boolean; sendAgain: boolean } // who may cancel may replace it too
}

// Those it waits for, cancelled or not
export const notSignedYet = ({ signers, signed }: Pick<Known, 'signers' | 'signed'>) => signers.filter((signer) => !signed.includes(signer))

function whoseSignature(signer: string, { signed, signatures }: Known): SignatureIs | undefined {
  if (!signed.includes(signer)) return undefined
  return signatures ? (signatures[signer] ?? 'checking') : 'theirs'
}

// A signature holds the hash of what was signed: one over another envelope says nothing of this one
const isOverAnother = ({ signature }: Answer, { dataHash }: Known): boolean =>
  !!signature && dataHash !== undefined && (signature as { DataHash?: unknown }).DataHash !== dataHash

// An answer is for the organizer and for whoever gave it: nobody else is told of a decline. A signature that came and is not
// in the contract is said to whoever gave it only: for the organizer it is one that is still to be looked at, or does not count
function standingOfSigner(signer: string, contract: Known, reader: string, answers: Answer[]): SignerStanding {
  const whose = whoseSignature(signer, contract)
  if (whose) return { identity: signer, is: whose === 'theirs' ? 'signed' : whose }
  const last = contract.from === reader || signer === reader ? lastAnswerOf(signer, contract, answers) : undefined
  const answer = last && isOverAnother(last, contract) ? undefined : last
  if (answer?.answer === 'declined') return { identity: signer, is: 'declined', note: answer.note }
  return { identity: signer, is: answer && signer === reader ? 'signed, not added' : 'not signed' }
}

export function standingOf(given: Known, reader: string, answers: Answer[] = [], now?: number): Standing {
  // Of somebody else's contract that is not opened, who signed is the organizer's word. The reader knows better of themselves
  const gaveNone = !answers.some((answer) => answer.answer === 'signed' && answer.from === reader && isAnswerTo(given, answer))
  const saidSigned = !given.signatures && given.from !== reader && given.signed.includes(reader) && gaveNone
  const contract = saidSigned ? { ...given, signed: given.signed.filter((signer) => signer !== reader) } : given
  const signers = contract.signers.map((signer) => standingOfSigner(signer, contract, reader, answers))
  const you = signers.find((signer) => signer.identity === reader)?.is
  const waitsFor = notSignedYet(contract)
  const organizes = contract.from === reader
  const whose = contract.signers.map((signer) => whoseSignature(signer, contract))
  const signatures = (['not understood', 'not theirs', 'checking', 'not checked'] as const).find((is) => whose.includes(is)) ?? 'theirs'
  // A cancel is the organizer's word beside the envelope, and takes back nothing of one that everybody is known to have signed
  const isConfirmed = signatures === 'theirs' && (organizes || !!contract.signatures) && !contract.notTrusted
  const isCancelled = !!contract.cancelled && !(isConfirmed && !waitsFor.length)
  const waits = !contract.cancelled && waitsFor.length > 0
  const asked = waits && waitsFor.includes(reader)
  const answered = !waits ? undefined : you === 'signed, not added' ? 'signed' : you === 'declined' ? 'declined' : undefined
  const own = asked ? lastAnswerOf(reader, contract, answers) : undefined
  const mayAnswer = asked && !contract.notTrusted && answered !== 'signed'
  const mayCancel = organizes && waits

  return {
    is: isCancelled ? 'cancelled' : !waits ? 'signed' : asked && !answered ? 'waiting for you' : 'waiting for others',
    waits,
    overdue: waits && !!contract.deadline && isPast(contract.deadline, now),
    signers,
    signatures,
    answered,
    saidSigned,
    signedAnother: !!own && isOverAnother(own, contract),
    youSigned: you === 'signed' || you === 'signed, not added',
    declined: mayCancel ? signers.filter((signer) => signer.is === 'declined').map((signer) => signer.identity) : [],
    may: {
      sign: mayAnswer && !contract.documentsMissing && !contract.documentsAnother,
      decline: mayAnswer && !organizes && !answered,
      remind: mayCancel && waitsFor.some((signer) => signer !== reader),
      cancel: mayCancel,
      sendAgain: organizes && contract.signers.some((signer) => signer !== reader),
    },
  }
}

// A contract can say it replaces any: only one of the same organizer is meant
export const isReplacedBy = (old: Pick<Contract, 'uniqueId' | 'from'>, { from, replaces }: Pick<Contract, 'from' | 'replaces'>): boolean =>
  !!replaces && old.from === from && stringGuidsEqual(old.uniqueId, replaces.id)
