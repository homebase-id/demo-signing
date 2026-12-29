import { getPublicSigningKey } from '@homebase-id/js-lib/auth'
import { clientFor } from '../auth/auth'
import { askWhoIsReady } from '../connections/signers'
import type { Signer } from '../envelope'
import { writeTime } from '../envelope/time'
import type { Contract } from '../files/contractFile'
import {
  changeContract,
  contractReader,
  deleteAnswer,
  driveKeys,
  readContract,
  readList,
  storeContract,
  type Change,
  type Listed,
  type SendTo,
  type SentTo,
} from '../files/drive'
import { NotDone } from '../files/refusal'
import { inTurn } from './inTurn'
import { signAndSend, type NewContract, type SendingStep } from './signAndSend'
import { signOpened, type ToSign } from './signOpened'
import { notSignedYet, standingOf } from './standing'
import { takeAnswersIn, type Steps, type TakenIn } from './takeAnswersIn'

// What the organizer does with their contracts, at their identity: send a new one, sign it, cancel it, remind of it, and take
// in the answers. What reads the list or changes a contract that is out takes the turn (inTurn) here, and the caller need not

const others = (signers: string[], { from }: Pick<Contract, 'from'>) => signers.filter((signer) => signer !== from)
const timeNow = () => writeTime(new Date(), 'This browser')

// The one way a contract is changed: signatures that are added, a cancel and a reminder. It is stored once and sent to the
// recipients, everybody else on it unless told otherwise, each with the key their drive has now. Whoever calls it has the turn
async function sendChange(
  identity: string,
  contract: Contract,
  change: Change,
  { recipients = others(contract.signers, contract), notification }: { recipients?: string[]; notification?: string } = {},
): Promise<SentTo> {
  const sendTo = await askWhoIsReady(clientFor(identity), recipients)
  // Nothing says that somebody was notified who was not
  if (notification !== undefined && !Object.keys(sendTo).length) throw new NotDone(`Nobody can be sent to now of ${recipients.join(', ')}.`)
  return changeContract(clientFor(identity), contract, change, { recipients, sendTo, notification })
}

// Who has not got the latest change, after one more: whoever it was not for may still miss the one before
export const stillNotSentTo = (before: string[], { to, notSentTo }: SentTo): string[] => [...before.filter((who) => !to.includes(who)), ...notSentTo]

// What the organizer's app does with the answers
const stepsFor = (identity: string): Steps => ({
  envelopeOf: (contract) => contractReader(clientFor(identity), contract).envelope(),
  publishedKeyOf: getPublicSigningKey,
  store: (contract, envelope) => sendChange(identity, contract, { envelope }),
  remove: (answer) => deleteAnswer(clientFor(identity), answer),
})

// Reads the list, and takes in the answers to the contracts this identity organizes
export const readContracts = (
  identity: string,
  on: {
    begin: () => boolean // when it has the turn: false when it is not wanted any more
    listed: (listed: Listed) => void // as soon as it is read, and again when a contract was changed
    takenIn: (came: Map<string, TakenIn>) => void
  },
): Promise<void> =>
  inTurn(async () => {
    if (!on.begin()) return
    const list = await readList(clientFor(identity))
    on.listed(list)
    const came = await takeAnswersIn(list.contracts, list.answers, identity, stepsFor(identity))
    on.takenIn(came)
    if ([...came.values()].some((one) => one.sent)) on.listed(await readList(clientFor(identity)))
  })

// The organizer's own signature, when they did not sign as they sent it: it goes straight into the contract
export async function signOwnContract(identity: string, contract: Contract, opened: ToSign, signer: Signer): Promise<SentTo> {
  const envelope = await signOpened(opened, contractReader(clientFor(identity), contract, opened.documents), signer)
  return inTurn(() => sendChange(identity, contract, { envelope }))
}

const cancel = (identity: string, contract: Contract, message: string) =>
  sendChange(identity, contract, { cancelled: { time: timeNow(), message: message.trim() } })

export const cancelContract = (identity: string, contract: Contract, message: string): Promise<SentTo> =>
  inTurn(() => cancel(identity, contract, message))

// Those who have not signed, also who declined: they can still sign
export const remindSigners = (identity: string, contract: Contract): Promise<SentTo> =>
  inTurn(() =>
    sendChange(
      identity,
      contract,
      { reminded: timeNow() },
      { recipients: others(notSignedYet(contract), contract), notification: `${identity} still waits for your signature` },
    ),
  )

export interface Sent extends SentTo {
  title: string
  replaced?: Replaced
}
export const sentToAnyone = ({ to, notSentTo }: SentTo) => to.length > notSentTo.length

// What became of the contract that was replaced
export interface Replaced {
  title: string
  notSentTo: string[] // who was not sent the cancel
  failed?: unknown // it is not cancelled
}

export interface ToSend {
  contract: NewContract
  signer?: Signer // none when the organizer does not sign
  sendTo: SendTo
  replacing?: { contract: Contract; message: string } // the message is that of the cancel
}

// A new contract. One it replaces is cancelled only when the new one is out: when it is not, the old one stands
export async function sendContract(
  identity: string,
  { contract, signer, sendTo, replacing }: ToSend,
  show?: (step: SendingStep) => void,
): Promise<Sent> {
  // Before the work, not after it: the files may be 500 MB. The sign-in first: when it ended, the key went with it
  clientFor(identity)
  await driveKeys()
  const sentTo = await signAndSend(contract, identity, signer, (upload) => storeContract(clientFor(identity), upload, sendTo), show)
  const sent = { title: contract.title, ...sentTo }
  return replacing ? { ...sent, replaced: await cancelReplaced(identity, replacing, sent) } : sent
}

// When the cancel fails both stand, and the organizer is told
async function cancelReplaced(identity: string, { contract: old, message }: NonNullable<ToSend['replacing']>, sent: SentTo): Promise<Replaced> {
  const { title } = old
  try {
    if (sent.to.length && !sentToAnyone(sent)) throw new NotDone('Nobody was sent the new one.')
    return { title, notSentTo: await inTurn(() => cancelAsItIsNow(identity, old, message)) }
  } catch (failed) {
    return { title, notSentTo: [], failed }
  }
}

// Signatures may have been added since the new one was begun
async function cancelAsItIsNow(identity: string, old: Contract, message: string): Promise<string[]> {
  const contract = await readContract(clientFor(identity), old)
  if (!contract) throw new NotDone('It is not among your contracts any more.')
  const { is, may } = standingOf(contract, identity)
  if (is === 'cancelled') return []
  if (!may.cancel) throw new NotDone('Everybody has signed it by now.')
  return (await cancel(identity, contract, message)).notSentTo
}
