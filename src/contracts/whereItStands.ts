import type { Contract } from '../files/contractFile'
import type { IconName } from '../ui/iconPaths'
import { notSignedYet, type Standing } from './standing'

// The line beside the buttons of an opened contract: how it stands and what happens next, as standing.ts has it
export interface Line {
  icon: IconName
  bad?: true
  title: string
  text?: string
}

type Known = Pick<Contract, 'from' | 'signers' | 'signed' | 'cancelled'> & { documentsAnother?: boolean }

const unsure: Partial<Record<Standing['signatures'], Line>> = {
  checking: { icon: 'schedule', title: 'Checking the signatures…' },
  'not checked': { icon: 'schedule', title: 'Not every signature could be checked now' },
}

// justDone is what the reader did a moment ago: the list, which says it too, is still being read
export function whereItStands(contract: Known, reader: string, standing: Standing, justDone?: 'signed' | 'declined' | 'cancelled'): Line | undefined {
  if (justDone === 'cancelled') return { icon: 'cancel', title: 'The contract is cancelled', text: 'Nobody can sign it any more.' }
  if (contract.cancelled) return undefined

  const organizes = contract.from === reader
  const others = notSignedYet(contract).filter((signer) => signer !== reader).length
  const waitsForOthers = others === 0 ? undefined : `It waits for ${others} ${others === 1 ? 'other' : 'others'}.`
  const answered = justDone ?? standing.answered

  if (answered === 'signed' && !organizes)
    return { icon: 'checkCircle', title: 'Signed', text: `Your signature is added to the contract when ${contract.from} opens this app.` }
  if (answered === 'signed') return { icon: 'checkCircle', title: 'Signed', text: waitsForOthers }
  if (standing.is === 'signed' && unsure[standing.signatures]) return unsure[standing.signatures]
  if (standing.is === 'signed') return { icon: 'checkCircle', title: contract.signers.length === 1 ? 'Signed' : 'Signed by everybody' }
  if (contract.documentsAnother && standing.is === 'waiting for you')
    return { icon: 'error', bad: true, title: 'This cannot be signed', text: 'A document is not the one the contract names.' }
  if (standing.signedAnother && !justDone)
    return { icon: 'error', bad: true, title: 'The contract is not the one you signed', text: `${contract.from} changed it since. You can answer it anew.` }
  if (answered === 'declined') return { icon: 'cancel', title: 'You declined', text: `${contract.from} is told. You can still sign.` }
  if (standing.youSigned) return { icon: 'checkCircle', title: 'You signed', text: waitsForOthers }
  if (contract.signed.includes(reader)) return unsure[standing.signatures]
  if (standing.is === 'waiting for others') return { icon: 'schedule', title: `Waiting for ${others} ${others === 1 ? 'person' : 'people'}` }
  return undefined
}
