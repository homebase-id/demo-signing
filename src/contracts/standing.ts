import { stringGuidsEqual } from '@homebase-id/js-lib/helpers'
import type { SignatureIs } from '../check/checkEnvelope'
import { lastAnswerOf, signedBy, withdrawnBy, type Answer, type Reason } from '../files/answerFile'
import type { Contract } from '../files/contractFile'
import { isPast } from './deadline'

// How a contract stands for the reader, whether it is in effect, and what they may do with it: worked out here and nowhere else. It is
// in effect when its organizer closed it, over the signature of everybody (openContract.ts), and nothing else makes it that

// What it goes by: for the list its content, for one that is opened its envelope, but for the cancel, which is not in there
export type Known = Pick<Contract, 'uniqueId' | 'from' | 'signers' | 'signed' | 'withdrawn' | 'deadline' | 'cancelled' | 'organizerDid'> & {
  notTrusted?: string
  // What the list does not know:
  documentsMissing?: boolean // they are still on their way
  // Of each signature that is there, also of one that does not count, which signed is without. None while that they signed is the
  // organizer's word: it was not checked yet
  signatures?: Record<string, SignatureIs>
  closed?: { time: string; is: SignatureIs } // by its organizer, over the signatures: whose the closure is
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
  // In effect: closed, and known to be. Kept: its organizer removed or changed it, and it is what the reader signed. Any other waits: for a
  // signature, or to be closed
  is: 'waiting for you' | 'waiting for others' | 'in effect' | 'cancelled' | 'kept'
  waits: boolean // for anybody's signature
  overdue: boolean
  signers: SignerStanding[]
  signatures: SignatureIs // of all that are in it together
  answered?: Answer['answer'] // what the reader answered, while the contract still waits for their signature
  signAgain: boolean // the reader, whose signature does not count any more
  youSigned: boolean // also when the organizer has not added the signature
  youWithdrew: boolean // whatever became of the contract since, but that it was closed
  canBeSigned: boolean // by who has not, or has taken it back: not one that is over, or whose documents have not come
  closed?: Known['closed']
  withdrewTooLate: boolean // the reader: it was closed with their signature all the same
  // Of those it waits for, who declined, and whose app rejected it. For the organizer: nobody else is told
  declined: string[]
  rejected: { identity: string; reason: Reason }[]
  withdrew: string[] // of those it waits for, but the reader: everybody is told
  may: { sign: boolean; decline: boolean; withdraw: boolean; remind: boolean; close: boolean; cancel: boolean } // who may cancel may replace it too
}

// Closed, with every signature and the closure known to be theirs: by the keys that each published when the reader first saw it so
export const isInEffect = ({ closed, signers, signatures, notTrusted }: Known): boolean =>
  closed?.is === 'theirs' && !notTrusted && signers.every((signer) => signatures?.[signer] === 'theirs')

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
  if (whose && (whose !== 'another key' || contract.closed)) return { identity: signer, is: whose === 'theirs' ? 'signed' : whose }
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
  // One that they took back counts no more, whenever the organizer takes it out of the contract: until that is closed
  const isTakenBack = !!withdrawnBy(reader, given, answers)
  const contract = isWord || (isTakenBack && !given.closed) ? withoutSignature(given, reader) : given
  const signers = contract.signers.map((signer) => standingOfSigner(signer, contract, reader, answers))
  const you = signers.find((signer) => signer.identity === reader)?.is
  const waitsFor = notSignedYet(contract)
  const organizes = contract.from === reader
  const whose = contract.signers.map((signer) => whoseSignature(signer, contract))
  const signatures = (['checking', 'not checked'] as const).find((is) => whose.includes(is)) ?? 'theirs'
  const { closed, cancelled, organizerDid, notTrusted } = contract
  // Nobody can sign one any more that its organizer cancelled, removed or changed. A cancel is their word beside the envelope, and
  // changes nothing of one that is closed
  const isOpen = !closed && !cancelled && !organizerDid && signers.length > 0
  const waits = isOpen && waitsFor.length > 0
  // Only when whose the signatures are was asked of everybody
  const mayClose = organizes && isOpen && !notTrusted && !waits && !!contract.signatures && signatures === 'theirs'
  const asked = waits && waitsFor.includes(reader)
  const signAgain = asked && you === 'another key'
  const answered = !waits ? undefined : you === 'signed, not added' ? 'signed' : you === 'declined' ? 'declined' : you === 'withdrew' ? 'withdrawn' : undefined
  const mayAnswer = asked && !notTrusted && answered !== 'signed'
  const canBeSigned = isOpen && !notTrusted && !contract.documentsMissing
  const mayCancel = organizes && isOpen
  // One that nobody can sign any more keeps every signature that was given
  const youSigned = you === 'signed' || you === 'signed, not added' || (!waits && !closed && you !== 'withdrew' && !!signedBy(reader, contract, answers))

  return {
    is:
      isInEffect(contract)
        ? 'in effect'
        : cancelled && !closed
          ? 'cancelled'
          : organizerDid
            ? 'kept'
            : mayClose || (asked && !answered && !notTrusted)
              ? 'waiting for you'
              : 'waiting for others',
    waits,
    overdue: waits && !!contract.deadline && isPast(contract.deadline, now),
    signers,
    signatures,
    answered,
    signAgain,
    youSigned,
    youWithdrew: you === 'withdrew',
    canBeSigned,
    closed,
    withdrewTooLate: isTakenBack && !!closed,
    declined: mayCancel ? signers.filter((signer) => signer.is === 'declined').map((signer) => signer.identity) : [],
    withdrew: isOpen ? signers.filter((signer) => signer.is === 'withdrew' && signer.identity !== reader).map((signer) => signer.identity) : [],
    rejected: mayCancel ? signers.flatMap(({ identity, reason }) => (reason ? [{ identity, reason }] : [])) : [],
    may: {
      sign: mayAnswer && canBeSigned,
      decline: mayAnswer && !organizes && !answered,
      withdraw: youSigned && !closed && !notTrusted,
      remind: mayCancel && waitsFor.some((signer) => signer !== reader),
      close: mayClose,
      cancel: mayCancel,
    },
  }
}

type Named = Pick<Contract, 'uniqueId' | 'from'>
// Whatever file it is in: by its unique id, and by its organizer, as somebody else can send one of the same id
export const isSame = (one: Named, other: Named): boolean => one.from === other.from && stringGuidsEqual(one.uniqueId, other.uniqueId)

// A contract can say it replaces any: only one of the same organizer is meant
export const isReplacedBy = (old: Named, { from, replaces }: Pick<Contract, 'from' | 'replaces'>): boolean =>
  !!replaces && isSame(old, { from, uniqueId: replaces.id })
