import { clientFor } from '../auth/auth'
import { keysOf } from '../connections/signers'
import { writeTime } from '../envelope/time'
import type { Contract } from '../files/contractFile'
import { changeContract, listContracts, type Change } from '../files/drive'
import { NotCancelled, NotSent } from '../files/refusal'
import { inTurn } from './inTurn'
import { notSignedYet, standingOf } from './standing'

// What the organizer does with a contract that is out, at their identity. Each gives those the change is not sent to

const others = (signers: string[], { from }: Contract) => signers.filter((signer) => signer !== from)
const timeNow = () => writeTime(new Date(), 'This browser')

// The one way a contract is changed: signatures that are added, a cancel and a reminder. It is stored once and sent to the
// recipients, everybody else on it unless told otherwise, each with the key their drive has now. Whoever calls it has the
// turn (inTurn)
export async function sendChange(
  identity: string,
  contract: Contract,
  change: Change,
  { recipients = others(contract.signers, contract), notification }: { recipients?: string[]; notification?: string } = {},
): Promise<string[]> {
  const sendTo = await keysOf(clientFor(identity), recipients)
  // Nothing says that somebody was notified who was not
  if (notification !== undefined && !Object.keys(sendTo).length) throw new NotSent(`Nobody can be sent to now of ${recipients.join(', ')}.`)
  return changeContract(clientFor(identity), contract, change, { recipients, sendTo, notification })
}

const cancel = (identity: string, contract: Contract, message: string) =>
  sendChange(identity, contract, { cancelled: { time: timeNow(), message: message.trim() } })

export const cancelContract = (identity: string, contract: Contract, message: string): Promise<string[]> =>
  inTurn(() => cancel(identity, contract, message))

// Those who have not signed, also who declined: they can still sign
export const remindSigners = (identity: string, contract: Contract): Promise<string[]> =>
  inTurn(() =>
    sendChange(
      identity,
      contract,
      { reminded: timeNow() },
      { recipients: others(notSignedYet(contract), contract), notification: `${identity} still waits for your signature` },
    ),
  )

export interface Sent {
  title: string
  to: string[]
  notSentTo: string[] // of those
}
export const sentToAnyone = ({ to, notSentTo }: Sent) => to.length > notSentTo.length

// What became of the contract that was replaced
export interface Replaced {
  title: string
  notSentTo: string[] // who was not sent the cancel
  failed?: unknown // it is not cancelled
}

// The new contract goes first, and the old one is cancelled only when that is out: when it is not, the old one stands. When
// the cancel fails both stand, and the organizer is told
export async function sendInPlaceOf(identity: string, old: Contract, message: string, send: () => Promise<Sent>): Promise<Sent & { replaced: Replaced }> {
  const sent = await send()
  try {
    if (sent.to.length && !sentToAnyone(sent)) throw new NotCancelled('Nobody was sent the new one.')
    return { ...sent, replaced: { title: old.title, notSentTo: await inTurn(() => cancelAsItIsNow(identity, old, message)) } }
  } catch (failed) {
    return { ...sent, replaced: { title: old.title, notSentTo: [], failed } }
  }
}

// Signatures may have been added since the new one was begun
async function cancelAsItIsNow(identity: string, { fileId }: Contract, message: string): Promise<string[]> {
  const contract = (await listContracts(clientFor(identity))).find((one) => one.fileId === fileId)
  if (!contract) throw new NotCancelled('It is not among your contracts any more.')
  const { is, may } = standingOf(contract, identity)
  if (is === 'cancelled') return []
  if (!may.cancel) throw new NotCancelled('Everybody has signed it by now.')
  return cancel(identity, contract, message)
}
