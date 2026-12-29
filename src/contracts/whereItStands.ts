import type { Contract } from '../files/contractFile'
import type { IconName } from '../ui/iconPaths'
import { dayInWords } from './deadline'
import { notSignedYet, type Standing } from './standing'

// The line beside the buttons of an opened contract: how it stands and what happens next, as standing.ts has it
export interface Line {
  icon: IconName
  title: string
  text?: string
}

type Known = Pick<Contract, 'from' | 'signers' | 'signed'>

// For the list and the opened contract, of one that the reader signed
export const whatOrganizerDid = ({ from, organizerDid }: Pick<Contract, 'from' | 'organizerDid'>): string | undefined =>
  organizerDid && `${from} ${organizerDid === 'removed' ? 'removed this contract' : 'changed this contract after you signed it'}.`

export const signAgain = 'Your signing key has changed, so your signature no longer counts.'
export const notReadNow = "You signed this. What you kept of it can't be read now."

// Whether it is in effect, and what it waits for: of every contract, also of one that is over. None while that is being checked
export function effectInWords(from: string, reader: string, { is, closed, signers, signatures, may }: Standing): string | undefined {
  if (is === 'in effect') return `In effect: signed by everyone, closed by ${from} on ${dayInWords(closed!.time)}`
  if (signatures === 'checking') return undefined
  if (closed?.is === 'another key') return `Not known to be in effect: ${from} closed it with a signing key they do not publish now`
  if (closed) return `Not known to be in effect: whether ${from} closed it could not be checked now`
  const signed = signers.filter((signer) => signer.is === 'signed').length
  if (signed < signers.length) return `Not in effect: ${signed} of ${signers.length} signed${signatures === 'not checked' ? ', and not every signature could be checked now' : ''}`
  if (is === 'cancelled' || is === 'kept') return 'Not in effect: everyone has signed, and it was not closed'
  return `Not in effect: everyone has signed, waiting for ${may.close || from === reader ? 'you' : from} to close it`
}

const unsure: Partial<Record<Standing['signatures'], Line>> = {
  checking: { icon: 'schedule', title: 'Checking the signatures…' },
  'not checked': { icon: 'schedule', title: 'Not every signature could be checked now' },
}

// justDone is what the reader did a moment ago: the list, which says it too, is still being read
export function whereItStands(contract: Known, reader: string, standing: Standing, justDone?: 'signed' | 'declined' | 'withdrawn' | 'closed' | 'cancelled'): Line | undefined {
  if (justDone === 'cancelled') return { icon: 'cancel', title: 'The contract is cancelled', text: 'Nobody can sign it any more.' }
  if (justDone === 'closed') return { icon: 'checkCircle', title: 'The contract is closed', text: 'It is in effect, and nobody can withdraw any more.' }
  if (standing.is === 'cancelled') return undefined
  const effect = effectInWords(contract.from, reader, standing)
  if (standing.closed)
    return standing.is === 'in effect'
      ? { icon: 'checkCircle', title: effect!, text: standing.withdrewTooLate ? `You withdrew your signature, and ${contract.from} closed it all the same. Your signed withdrawal stays among your files.` : undefined }
      : { icon: 'schedule', title: effect ?? 'Checking who closed it…' }

  const organizes = contract.from === reader
  const others = notSignedYet(contract).filter((signer) => signer !== reader).length
  const answered = justDone ?? standing.answered

  if (standing.signAgain && !justDone) return { icon: 'edit', title: signAgain, text: 'Sign again.' }
  if (answered === 'signed' && !organizes)
    return { icon: 'checkCircle', title: 'Signed', text: `Your signature is added to the contract when ${contract.from} opens this app.` }
  if (answered === 'signed') return { icon: 'checkCircle', title: 'Signed' }
  if (standing.may.close) return { icon: 'edit', title: 'Everyone has signed. Close the contract', text: 'It takes effect then, and nobody can withdraw any more.' }
  if (answered === 'declined') return { icon: 'cancel', title: 'You declined', text: `${contract.from} is told. You can still sign.` }
  if (answered === 'withdrawn')
    return { icon: 'cancel', title: 'You withdrew your signature', text: `${organizes ? 'The others are' : `${contract.from} is`} told. You can sign again.` }
  if (standing.youSigned) return { icon: 'checkCircle', title: 'You signed', text: effect }
  if (!others || contract.signed.includes(reader)) return unsure[standing.signatures] ?? { icon: 'schedule', title: 'Everyone has signed', text: effect }
  if (standing.is === 'waiting for others') return { icon: 'schedule', title: `Waiting for ${others} ${others === 1 ? 'person' : 'people'}` }
  return undefined
}
