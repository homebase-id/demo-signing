import type { Contract } from '../files/contractFile'
import type { IconName } from '../ui/iconPaths'
import { dayInWords } from './deadline'
import { isFromTheFuture } from './openContract'
import type { Answer } from '../files/answerFile'
import { whatBecame, type Delivery } from './delivery'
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
  if (is === 'in effect') return `In effect: signed by everyone, closed by ${from}${isFromTheFuture(closed!.time) ? '' : ` on ${dayInWords(closed!.time)}`}`
  if (signatures === 'checking' || closed?.is === 'checking') return undefined
  if (closed) return `Not known to be in effect: ${whyNotKnown(from, closed, signers)}`
  const signed = signers.filter((signer) => signer.is === 'signed').length
  if (signed < signers.length) return `Not in effect: ${signed} of ${signers.length} signed${signatures === 'not checked' ? ', and not every signature could be checked now' : ''}`
  if (is === 'cancelled' || is === 'kept') return 'Not in effect: everyone has signed, and it was not closed'
  return `Not in effect: everyone has signed, waiting for ${may.close || from === reader ? 'you' : from} to close it`
}

// Of one that is closed: a key that is another says more than one that could not be asked for
function whyNotKnown(from: string, closed: NonNullable<Standing['closed']>, signers: Standing['signers']): string {
  const those = (is: 'another key' | 'not checked') => signers.filter((signer) => signer.is === is).map((signer) => signer.identity)
  const isClosing = closed.is === 'another key'
  // The organizer signed with the key they closed it with
  const others = those('another key').filter((who) => !(isClosing && who === from))
  const parts = [...(others.length ? [`the ${others.length === 1 ? 'signature' : 'signatures'} of ${others.join(', ')}`] : []), ...(isClosing ? [`the closing by ${from}`] : [])]
  if (parts.length) return `${parts.join(' and ')} ${others.length + Number(isClosing) === 1 ? 'is with a key' : 'are with keys'} they do not publish now`
  return `${[...new Set([...those('not checked'), ...(closed.is === 'not checked' ? [from] : [])])].join(', ')} could not be asked for their key`
}

const unsure: Partial<Record<Standing['signatures'], Line>> = {
  checking: { icon: 'schedule', title: 'Checking the signatures…' },
  'not checked': { icon: 'schedule', title: 'Not every signature could be checked now' },
}

// justDone is what the reader did a moment ago: the list, which says it too, is still being read. deliveries: what became of what they sent of it
export function whereItStands(contract: Known, reader: string, standing: Standing, justDone?: 'signed' | 'declined' | 'withdrawn' | 'closed' | 'cancelled', deliveries?: Delivery[]): Line | undefined {
  if (justDone === 'cancelled') return { icon: 'cancel', title: 'The contract is cancelled', text: 'Nobody can sign it any more.' }
  if (justDone === 'closed') return { icon: 'checkCircle', title: 'The contract is closed', text: 'It is in effect, and nobody can withdraw any more.' }
  if (standing.is === 'cancelled') return undefined
  const effect = effectInWords(contract.from, reader, standing)
  if (standing.closed)
    return standing.is === 'in effect'
      ? { icon: 'checkCircle', title: effect!, text: standing.withdrewTooLate ? `You withdrew your signature, and ${contract.from} closed it all the same. Your signed withdrawal stays among your files.` : undefined }
      : { icon: 'schedule', title: effect ?? 'Checking the signatures…' }

  const organizes = contract.from === reader
  const missing = notSignedYet(contract)
  const others = missing.filter((signer) => signer !== reader).length
  const answered = justDone ?? (standing.youWithdrew ? 'withdrawn' : standing.answered)
  // That somebody has it is said only when it has arrived. What the list does not say yet was answered a moment ago
  const isListed = !justDone || justDone === (standing.youWithdrew ? 'withdrawn' : standing.answered)
  const told = (answer: Answer['answer'], arrived: string, then?: string) => {
    const known = isListed ? deliveries : []
    const { hasArrived, line } = organizes ? whatBecame(undefined, known) : whatBecame(answer, known, justDone && contract.from)
    return [hasArrived ? arrived : line && `${line}.`, standing.canBeSigned && then].filter(Boolean).join(' ') || undefined
  }

  if (standing.signAgain && !justDone) return { icon: 'edit', title: signAgain, text: standing.canBeSigned ? 'Sign again.' : undefined }
  if (answered === 'signed' && !organizes)
    return { icon: 'checkCircle', title: 'Signed', text: told('signed', `Your signature is added to the contract when ${contract.from} opens this app.`) }
  if (answered === 'signed') return { icon: 'checkCircle', title: 'Signed' }
  if (standing.may.close) return { icon: 'edit', title: 'Everyone has signed. Close the contract', text: 'It takes effect then, and nobody can withdraw any more.' }
  if (answered === 'declined') return { icon: 'cancel', title: 'You declined', text: told('declined', `${contract.from} is told.`, 'You can still sign.') }
  // The organizer's own signature is still in the contract until that is changed and sent
  if (answered === 'withdrawn' && organizes && contract.signed.includes(reader))
    return { icon: 'cancel', title: 'You withdrew your signature', text: 'The others are still to be told.' }
  if (answered === 'withdrawn')
    return { icon: 'cancel', title: 'You withdrew your signature', text: told('withdrawn', `${organizes ? 'The others are' : `${contract.from} is`} told.`, 'You can sign again.') }
  if (standing.youSigned) return { icon: 'checkCircle', title: 'You signed', text: effect }
  if (!missing.length) return unsure[standing.signatures] ?? { icon: 'schedule', title: 'Everyone has signed', text: effect }
  if (contract.signed.includes(reader)) return unsure[standing.signatures]
  if (others && standing.is === 'waiting for others') return { icon: 'schedule', title: `Waiting for ${others} ${others === 1 ? 'person' : 'people'}` }
  return undefined
}
