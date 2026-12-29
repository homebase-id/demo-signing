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

export interface Standing {
  is: 'waiting for you' | 'waiting for others' | 'signed' | 'cancelled'
  overdue: boolean
  answered?: Answer['answer'] // what the reader answered, while the contract still waits for their signature
  youSigned: boolean // also when the organizer has not added the signature
  declined: string[] // who did, of those it waits for. For the organizer: nobody else is told
  may: { sign: boolean; decline: boolean; remind: boolean; cancel: boolean; replace: boolean }
}

// Those it waits for, cancelled or not
export const notSignedYet = ({ signers, signed }: Pick<Known, 'signers' | 'signed'>) => signers.filter((signer) => !signed.includes(signer))

export function standingOf(contract: Known, reader: string, answers: Answer[] = [], now?: number): Standing {
  const waitsFor = notSignedYet(contract)
  const organizes = contract.from === reader
  const waits = !contract.cancelled && waitsFor.length > 0
  const asked = waits && waitsFor.includes(reader)
  const answerOf = (who: string) => lastAnswerOf(who, contract, answers)?.answer
  const answered = asked ? answerOf(reader) : undefined
  const mayAnswer = asked && !contract.notTrusted && answered !== 'signed'
  const mayCancel = organizes && waits

  return {
    is: contract.cancelled ? 'cancelled' : !waits ? 'signed' : asked && !answered ? 'waiting for you' : 'waiting for others',
    overdue: waits && !!contract.deadline && isPast(contract.deadline, now),
    answered,
    youSigned: contract.signed.includes(reader) || answerOf(reader) === 'signed',
    declined: mayCancel ? waitsFor.filter((signer) => answerOf(signer) === 'declined') : [],
    may: {
      sign: mayAnswer && !contract.documentsMissing,
      decline: mayAnswer && !organizes && !answered,
      remind: mayCancel && waitsFor.some((signer) => signer !== reader),
      cancel: mayCancel,
      replace: mayCancel,
    },
  }
}

// A contract can say it replaces any: only one of the same organizer is meant
export const isReplacedBy = (old: Pick<Contract, 'uniqueId' | 'from'>, { from, replaces }: Pick<Contract, 'from' | 'replaces'>): boolean =>
  !!replaces && old.from === from && stringGuidsEqual(old.uniqueId, replaces.id)
