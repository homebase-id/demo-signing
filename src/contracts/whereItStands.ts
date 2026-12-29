import type { Contract } from '../files/contractFile'
import type { IconName } from '../ui/iconPaths'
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

const unsure: Partial<Record<Standing['signatures'], Line>> = {
  checking: { icon: 'schedule', title: 'Checking the signatures…' },
  'not checked': { icon: 'schedule', title: 'Not every signature could be checked now' },
}

// justDone is what the reader did a moment ago: the list, which says it too, is still being read
export function whereItStands(contract: Known, reader: string, standing: Standing, justDone?: 'signed' | 'declined' | 'withdrawn' | 'cancelled'): Line | undefined {
  if (justDone === 'cancelled') return { icon: 'cancel', title: 'The contract is cancelled', text: 'Nobody can sign it any more.' }
  if (standing.is === 'cancelled') return undefined

  const organizes = contract.from === reader
  const others = notSignedYet(contract).filter((signer) => signer !== reader).length
  const waitsForOthers = others === 0 || !standing.waits ? undefined : `It waits for ${others} ${others === 1 ? 'other' : 'others'}.`
  const answered = justDone ?? standing.answered

  if (standing.signAgain && !justDone) return { icon: 'edit', title: signAgain, text: 'Sign again.' }
  if (answered === 'signed' && !organizes)
    return { icon: 'checkCircle', title: 'Signed', text: `Your signature is added to the contract when ${contract.from} opens this app.` }
  if (answered === 'signed') return { icon: 'checkCircle', title: 'Signed', text: waitsForOthers }
  if (standing.is === 'signed' && unsure[standing.signatures]) return unsure[standing.signatures]
  if (standing.is === 'signed' && others === 0) return { icon: 'checkCircle', title: contract.signers.length === 1 ? 'Signed' : 'Signed by everybody' }
  if (answered === 'declined') return { icon: 'cancel', title: 'You declined', text: `${contract.from} is told. You can still sign.` }
  if (answered === 'withdrawn')
    return { icon: 'cancel', title: 'You withdrew your signature', text: `${organizes ? 'The others are' : `${contract.from} is`} told. You can sign again.` }
  if (standing.youSigned) return { icon: 'checkCircle', title: 'You signed', text: waitsForOthers }
  if (contract.signed.includes(reader)) return unsure[standing.signatures]
  if (standing.is === 'waiting for others') return { icon: 'schedule', title: `Waiting for ${others} ${others === 1 ? 'person' : 'people'}` }
  return undefined
}
