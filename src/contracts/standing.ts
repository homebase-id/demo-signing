import { stringGuidsEqual } from '@homebase-id/js-lib/helpers'
import { lastAnswerOf, type Answer } from '../files/answerFile'
import type { Contract } from '../files/contractFile'
import { isPast } from './deadline'

// How a contract stands for the reader, and what they may do with it: worked out here and nowhere else

// What it goes by: for the list its content, for one that is opened its envelope, but for the cancel, which is not in there
export type Known = Pick<Contract, 'uniqueId' | 'from' | 'signers' | 'signed' | 'deadline' | 'cancelled'> & {
  notTrusted?: string
  documentsMissing?: boolean // they are still on their way. The list does not know
}

// How it stands with one of the signers, as far as the reader is told
export interface SignerStanding {
  identity: string
  is: 'signed' | 'signed, not added' | 'declined' | 'not signed' // not added: by the organizer, to the contract
  note?: string // with a decline
}

export interface Standing {
  is: 'waiting for you' | 'waiting for others' | 'signed' | 'cancelled'
  waits: boolean // for anybody
  overdue: boolean
  signers: SignerStanding[]
  answered?: Answer['answer'] // what the reader answered, while the contract still waits for their signature
  youSigned: boolean // also when the organizer has not added the signature
  declined: string[] // who did, of those it waits for. For the organizer: nobody else is told
  may: { sign: boolean; decline: boolean; remind: boolean; cancel: boolean } // who may cancel may replace it too
}

// Those it waits for, cancelled or not
export const notSignedYet = ({ signers, signed }: Pick<Known, 'signers' | 'signed'>) => signers.filter((signer) => !signed.includes(signer))

// An answer is for the organizer and for whoever gave it: nobody else is told of a decline. A signature that came and is not
// in the contract is said to whoever gave it only: for the organizer it is one that is still to be looked at, or does not count
function standingOfSigner(signer: string, contract: Known, reader: string, answers: Answer[]): SignerStanding {
  if (contract.signed.includes(signer)) return { identity: signer, is: 'signed' }
  const answer = contract.from === reader || signer === reader ? lastAnswerOf(signer, contract, answers) : undefined
  if (answer?.answer === 'declined') return { identity: signer, is: 'declined', note: answer.note }
  return { identity: signer, is: answer && signer === reader ? 'signed, not added' : 'not signed' }
}

export function standingOf(contract: Known, reader: string, answers: Answer[] = [], now?: number): Standing {
  const signers = contract.signers.map((signer) => standingOfSigner(signer, contract, reader, answers))
  const you = signers.find((signer) => signer.identity === reader)?.is
  const waitsFor = notSignedYet(contract)
  const organizes = contract.from === reader
  const waits = !contract.cancelled && waitsFor.length > 0
  const asked = waits && waitsFor.includes(reader)
  const answered = !waits ? undefined : you === 'signed, not added' ? 'signed' : you === 'declined' ? 'declined' : undefined
  const mayAnswer = asked && !contract.notTrusted && answered !== 'signed'
  const mayCancel = organizes && waits

  return {
    is: contract.cancelled ? 'cancelled' : !waits ? 'signed' : asked && !answered ? 'waiting for you' : 'waiting for others',
    waits,
    overdue: waits && !!contract.deadline && isPast(contract.deadline, now),
    signers,
    answered,
    youSigned: you === 'signed' || you === 'signed, not added',
    declined: mayCancel ? signers.filter((signer) => signer.is === 'declined').map((signer) => signer.identity) : [],
    may: {
      sign: mayAnswer && !contract.documentsMissing,
      decline: mayAnswer && !organizes && !answered,
      remind: mayCancel && waitsFor.some((signer) => signer !== reader),
      cancel: mayCancel,
    },
  }
}

// A contract can say it replaces any: only one of the same organizer is meant
export const isReplacedBy = (old: Pick<Contract, 'uniqueId' | 'from'>, { from, replaces }: Pick<Contract, 'from' | 'replaces'>): boolean =>
  !!replaces && old.from === from && stringGuidsEqual(old.uniqueId, replaces.id)
