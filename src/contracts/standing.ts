import { stringGuidsEqual } from '@homebase-id/js-lib/helpers'
import type { SignatureIs } from '../check/checkEnvelope'
import { lastAnswerOf, signedBy, withdrawnBy, type Answer, type Reason } from '../files/answerFile'
import type { Contract } from '../files/contractFile'
import { isPast } from './deadline'

// How a contract stands for the reader, and what they may do with it: worked out here and nowhere else

// What it goes by: for the list its content, for one that is opened its envelope, but for the cancel, which is not in there
export type Known = Pick<Contract, 'uniqueId' | 'from' | 'signers' | 'signed' | 'withdrawn' | 'deadline' | 'cancelled' | 'organizerDid'> & {
  notTrusted?: string
  // What the list does not know:
  documentsMissing?: boolean // they are still on their way
  // Of each signature that is there, also of one that does not count, which signed is without. None while that they signed is the
  // organizer's word: it was not checked yet
  signatures?: Record<string, SignatureIs>
  isAnswerOld?: boolean // the reader signed, in their own answer, with another key than they publish now
}

// How it stands with one of the signers, as far as the reader is told
export interface SignerStanding {
  identity: string
  // checking and not checked: there is a signature in their name, and whose it is they have not said. Another key: it does not count
  // as they have another now, and they have to sign again. Not added: by the organizer, to the contract
  is: 'signed' | Exclude<SignatureIs, 'theirs'> | 'signed, not added' | 'withdrew' | 'declined' | 'rejected' | 'not signed'
  note?: string // with a decline, or a withdrawal
  reason?: Reason // their app rejected it
}

export interface Standing {
  is: 'waiting for you' | 'waiting for others' | 'signed' | 'cancelled'
  waits: boolean // for anybody
  overdue: boolean
  signers: SignerStanding[]
  signatures: SignatureIs // of all that are in it together
  answered?: Answer['answer'] // what the reader answered, while the contract still waits for their signature
  signAgain: boolean // the reader, whose signature does not count any more
  youSigned: boolean // also when the organizer has not added the signature
  // Of those it waits for, who declined, and whose app rejected it. For the organizer: nobody else is told
  declined: string[]
  rejected: { identity: string; reason: Reason }[]
  withdrew: string[] // of those it waits for, but the reader: everybody is told
  may: { sign: boolean; decline: boolean; withdraw: boolean; remind: boolean; cancel: boolean; sendAgain: boolean } // who may cancel may replace it too
}

// Those it waits for, cancelled or not
export const notSignedYet = ({ signers, signed }: Pick<Known, 'signers' | 'signed'>) => signers.filter((signer) => !signed.includes(signer))

function whoseSignature(signer: string, { signed, signatures }: Known): SignatureIs | undefined {
  if (signatures?.[signer] === 'another key') return 'another key'
  if (!signed.includes(signer)) return undefined
  return signatures ? (signatures[signer] ?? 'checking') : 'theirs'
}

// An answer is for the organizer and for whoever gave it: nobody else is told of a decline. A signature that came and is not
// in the contract is said to whoever gave it only: for the organizer it is one that is still to be looked at, or does not count
function standingOfSigner(signer: string, contract: Known, reader: string, answers: Answer[]): SignerStanding {
  const whose = whoseSignature(signer, contract)
  if (whose && whose !== 'another key') return { identity: signer, is: whose === 'theirs' ? 'signed' : whose }
  const answer = contract.from === reader || signer === reader ? lastAnswerOf(signer, contract, answers) : undefined
  if (answer?.answer === 'declined') return { identity: signer, is: 'declined', note: answer.note }
  if (answer?.answer === 'withdrawn') return { identity: signer, is: 'withdrew', note: answer.note }
  if (answer?.rejected) return { identity: signer, is: 'rejected', reason: answer.rejected.reason }
  if (answer && signer === reader) return { identity: signer, is: contract.isAnswerOld ? 'another key' : 'signed, not added' }
  // By the organizer's word, which nobody needs for what they did themselves
  if (!whose && contract.withdrawn?.[signer] && (signer !== reader || contract.from === reader)) return { identity: signer, is: 'withdrew' }
  // One in the reader's own name that they never made is none
  return { identity: signer, is: whose && (signer !== reader || contract.from === reader) ? whose : 'not signed' }
}

const withoutSignature = (contract: Known, who: string): Known => ({
  ...contract,
  signed: contract.signed.filter((signer) => signer !== who),
  signatures: contract.signatures && Object.fromEntries(Object.entries(contract.signatures).filter(([signer]) => signer !== who)),
})

export function standingOf(given: Known, reader: string, all: Answer[] = [], now?: number): Standing {
  // That the reader's app rejected it before is no answer of theirs to what is there now
  const answers = all.filter((answer) => !(answer.from === reader && answer.answer === 'rejected'))
  // Until somebody else's contract is checked, who signed is the organizer's word. The reader knows better of themselves
  const isWord = !given.signatures && given.from !== reader && !signedBy(reader, given, answers)
  // One that they took back counts no more, whenever the organizer takes it out of the contract
  const contract = isWord || withdrawnBy(reader, given, answers) ? withoutSignature(given, reader) : given
  const signers = contract.signers.map((signer) => standingOfSigner(signer, contract, reader, answers))
  const you = signers.find((signer) => signer.identity === reader)?.is
  const waitsFor = notSignedYet(contract)
  const organizes = contract.from === reader
  const whose = contract.signers.map((signer) => whoseSignature(signer, contract))
  const signatures = (['checking', 'not checked'] as const).find((is) => whose.includes(is)) ?? 'theirs'
  // A cancel is the organizer's word beside the envelope, and takes back nothing of one that everybody is known to have signed
  const isConfirmed = signatures === 'theirs' && (organizes || !!contract.signatures) && !contract.notTrusted
  const isCancelled = !!contract.cancelled && !(isConfirmed && !waitsFor.length)
  // Nobody can sign one any more that its organizer removed or changed
  const waits = !contract.cancelled && !contract.organizerDid && waitsFor.length > 0
  const asked = waits && waitsFor.includes(reader)
  const signAgain = asked && you === 'another key'
  const answered = !waits ? undefined : you === 'signed, not added' ? 'signed' : you === 'declined' ? 'declined' : you === 'withdrew' ? 'withdrawn' : undefined
  const mayAnswer = asked && !contract.notTrusted && answered !== 'signed'
  const mayCancel = organizes && waits
  // One that waits for nobody any more keeps every signature that was given
  const youSigned = you === 'signed' || you === 'signed, not added' || (!waits && you !== 'withdrew' && !!signedBy(reader, contract, answers))

  return {
    is: isCancelled ? 'cancelled' : !waits && signers.length ? 'signed' : asked && !answered && !contract.notTrusted ? 'waiting for you' : 'waiting for others',
    waits,
    overdue: waits && !!contract.deadline && isPast(contract.deadline, now),
    signers,
    signatures,
    answered,
    signAgain,
    youSigned,
    declined: mayCancel ? signers.filter((signer) => signer.is === 'declined').map((signer) => signer.identity) : [],
    withdrew: waits ? signers.filter((signer) => signer.is === 'withdrew' && signer.identity !== reader).map((signer) => signer.identity) : [],
    rejected: mayCancel ? signers.flatMap(({ identity, reason }) => (reason ? [{ identity, reason }] : [])) : [],
    may: {
      sign: mayAnswer && !contract.documentsMissing,
      decline: mayAnswer && !organizes && !answered,
      withdraw: youSigned && !contract.notTrusted,
      remind: mayCancel && waitsFor.some((signer) => signer !== reader),
      cancel: mayCancel,
      sendAgain: organizes && contract.signers.some((signer) => signer !== reader),
    },
  }
}

type Named = Pick<Contract, 'uniqueId' | 'from'>
// Whatever file it is in: by its unique id, and by its organizer, as somebody else can send one of the same id
export const isSame = (one: Named, other: Named): boolean => one.from === other.from && stringGuidsEqual(one.uniqueId, other.uniqueId)

// A contract can say it replaces any: only one of the same organizer is meant
export const isReplacedBy = (old: Named, { from, replaces }: Pick<Contract, 'from' | 'replaces'>): boolean =>
  !!replaces && isSame(old, { from, uniqueId: replaces.id })
