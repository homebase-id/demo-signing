import { getPublicSigningKey } from '@homebase-id/js-lib/auth'
import { clientFor } from '../auth/auth'
import { askWhoIsReady } from '../connections/signers'
import { askForKey, keyAnswerInWords } from '../check/checkEnvelope'
import { closeEnvelope, readSignedEnvelope, signEnvelope, withoutSignatureOf, type Signer } from '../envelope'
import { writeTime } from '../envelope/time'
import type { Contract } from '../files/contractFile'
import {
  changeContract,
  contractReader,
  deleteAnswer,
  driveKeys,
  isOut,
  readAnswers,
  readEnvelope,
  readList,
  storeContract,
  type Change,
  type Listed,
  type SendTo,
  type SentTo,
} from '../files/drive'
import { ContractChanged, NotDone } from '../files/refusal'
import { once } from '../once'
import { checkOwnKey } from '../sign/ownKey'
import { asItIsNow, toSignNow } from './asItIsNow'
import { inTurn } from './inTurn'
import type { OpenedContract } from './openContract'
import { signAndSend, type NewContract, type SendingStep } from './signAndSend'
import { readyToSign } from './readyToSign'
import { notSignedYet } from './standing'
import { takeAnswersIn, takeIn, type Steps, type TakenIn } from './takeAnswersIn'

// What the organizer does with their contracts, at their identity: send a new one, sign it, close it, cancel it, remind of it, send it
// again, and take in the answers. What reads the list or changes a contract that is out takes the turn (inTurn) here, and the caller need not

const others = (signers: string[], { from }: Pick<Contract, 'from'>) => signers.filter((signer) => signer !== from)
const timeNow = () => writeTime(new Date(), 'This browser')

// The one way a contract is changed: signatures that are added or taken out, its closure, a cancel, a reminder and a second sending. It is stored once and sent to the
// recipients, everybody else on it unless told otherwise, each with the key their drive has now. Whoever calls it has the turn
export async function sendChange(
  identity: string,
  contract: Contract,
  change: Change,
  { recipients = others(contract.signers, contract), notification }: { recipients?: string[]; notification?: string } = {},
): Promise<SentTo> {
  const sendTo = await askWhoIsReady(clientFor(identity), recipients)
  // A reminder and a second sending are for nothing else than to reach them
  if (!change.envelope && !change.cancelled && !Object.keys(sendTo).length) throw new NotDone(`Nobody can be sent to now of ${recipients.join(', ')}.`)
  return changeContract(clientFor(identity), contract, change, { recipients, sendTo, notification })
}

// Who has not got the latest change, after one more: whoever it was not for may still miss the one before, and so may everybody
// when it is not known whom it was sent to
export const stillNotSentTo = (before: string[], { to, notSentTo, notKnown }: SentTo): string[] => [
  ...new Set([...before.filter((who) => notKnown || !to.includes(who)), ...notSentTo]),
]

// What the organizer's app does with the answers
const stepsFor = (identity: string): Steps => ({
  envelopeOf: async (contract) => readSignedEnvelope(await readEnvelope(clientFor(identity), contract)),
  withdrawalOf: async ({ fileId, withdrawal }) => readSignedEnvelope(await readEnvelope(clientFor(identity), { fileId, header: withdrawal! })),
  publishedKeyOf: getPublicSigningKey,
  store: (contract, change) => sendChange(identity, contract, change),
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

// The organizer's own signature, when they did not sign as they sent it: it goes straight into the contract. That they withdrew before is
// deleted first, or the next reading would take out the new one with it
export async function signOwnContract(identity: string, contract: Contract, opened: OpenedContract, signer: Signer): Promise<SentTo> {
  await checkOwnKey(signer)
  await readyToSign(opened, contractReader(clientFor(identity), contract, opened.documents))
  return inTurn(async () => {
    const now = await toSignNow(identity, contract, opened) // with the signatures that were taken in since
    const envelope = await signEnvelope(withoutSignatureOf(now.envelope, identity), signer)
    for (const before of now.withdrawn) await deleteAnswer(clientFor(identity), before)
    return sendChange(identity, now.contract, { envelope })
  })
}

type AsItIs = Awaited<ReturnType<typeof asItIsNow>>
const whyOver = ({ known }: AsItIs): string => (known.closed ? 'It is closed already.' : 'It is cancelled already.')

/**
 * Closes the contract, over the signature of everybody: from then on it is in effect, and nobody changes it any more. What came in the
 * meantime is looked at first: a withdrawal, or whatever else is to be taken in, is left to the next reading, and the contract is not closed. Nor is it with a
 * signature that does not count now
 */
export async function closeContract(identity: string, read: Contract, { dataHash }: OpenedContract, signer: Signer): Promise<SentTo> {
  await checkOwnKey(signer)
  return inTurn(async () => {
    const now = await asItIsNow(identity, read)
    const { contract, opened, known, standing } = now
    if (known.closed || contract.cancelled) throw new ContractChanged(whyOver(now))
    if (opened.notTrusted || opened.dataHash !== dataHash) throw new ContractChanged('It was changed in the meantime.')

    const steps = { ...stepsFor(identity), publishedKeyOf: once(getPublicSigningKey) }
    const isToBeTakenIn = ({ envelope }: Pick<OpenedContract, 'envelope'>) => {
      const withdrew = known.signed.filter((signer) => !envelope!.Signatures.some((one) => one.Identity === signer))
      throw new ContractChanged(withdrew.length ? `${withdrew.join(', ')} withdrew the signature in the meantime.` : 'Another signature came in the meantime.')
    }
    const answers = (await readAnswers(clientFor(identity), contract)).filter(({ answer }) => answer === 'signed' || answer === 'withdrawn')
    const { unusable } = await takeIn(contract, answers, { ...steps, store: async (_, change) => isToBeTakenIn(change), remove: async () => {} })
    const unknown = unusable.find((one) => one.notNow)
    if (unknown) throw new NotDone(`What ${unknown.from} answered cannot be checked now: ${unknown.reason}.`)

    if (standing.waits) throw new ContractChanged(`It waits for ${notSignedYet(known).join(', ')}.`)
    const signatures = opened.envelope!.Signatures
    for (const [i, key] of (await Promise.all(signatures.map((one) => askForKey(steps.publishedKeyOf, one)))).entries()) {
      const { Identity: who } = signatures[i]
      if (key.is === 'another') throw new ContractChanged(`${who} has another signing key now, and has to sign again first.`)
      if (key.is !== 'published') throw new NotDone(`Whether the signature of ${who} counts is not known now: ${keyAnswerInWords(who, key)}.`)
    }
    return sendChange(identity, contract, { envelope: await closeEnvelope(opened.envelope!, signer, steps.publishedKeyOf) })
  })
}

async function cancel(identity: string, now: AsItIs, message: string): Promise<SentTo> {
  const { contract, standing } = now
  if (!standing.may.cancel) throw new ContractChanged(whyOver(now))
  return sendChange(identity, contract, { cancelled: { time: timeNow(), message: message.trim() } })
}

export const cancelContract = (identity: string, read: Contract, message: string): Promise<SentTo> =>
  inTurn(async () => cancel(identity, await asItIsNow(identity, read), message))

// Those who have not signed, also who declined: they can still sign. And those who have to sign again, by what is known on the screen
export const remindSigners = (identity: string, read: Contract, again: string[] = []): Promise<SentTo> =>
  inTurn(async () => {
    const now = await asItIsNow(identity, read, again)
    const { contract, known, standing } = now
    if (!standing.may.remind) throw new ContractChanged(standing.may.cancel ? 'Everybody else has signed it by now.' : whyOver(now))
    const recipients = others(notSignedYet(known), contract)
    return sendChange(identity, contract, { reminded: timeNow() }, { recipients, notification: `${identity} still waits for your signature` })
  })

// The contract as it is, to everybody else on it, for who missed a change of it. Nobody is notified
export const sendAgain = (identity: string, read: Contract): Promise<SentTo> =>
  inTurn(async () => sendChange(identity, (await asItIsNow(identity, read)).contract, {}))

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
  if (signer) await checkOwnKey(signer)
  const sentTo = await signAndSend(contract, identity, signer, (upload) => storeContract(clientFor(identity), upload, sendTo), show)
  return sentAs(identity, contract, sentTo, replacing)
}

// What became of one of which it was not known whether it is out, by its unique id. None when it is not: it can be sent again
export async function lookUpSent(identity: string, { contract, sendTo, replacing }: ToSend, uniqueId: string): Promise<Sent | undefined> {
  if (!(await isOut(clientFor(identity), uniqueId))) return undefined
  const to = Object.keys(sendTo)
  return sentAs(identity, contract, { to, notSentTo: [], ...(to.length > 0 && { notKnown: true }) }, replacing)
}

async function sentAs(identity: string, { title }: NewContract, sentTo: SentTo, replacing: ToSend['replacing']): Promise<Sent> {
  const sent = { title, ...sentTo }
  return replacing ? { ...sent, replaced: await cancelReplaced(identity, replacing, sent) } : sent
}

// When the cancel fails both stand, and the organizer is told
async function cancelReplaced(identity: string, { contract: old, message }: NonNullable<ToSend['replacing']>, sent: SentTo): Promise<Replaced> {
  const { title } = old
  try {
    if (sent.to.length && !sentToAnyone(sent)) throw new NotDone('Nobody was sent the new one.')
    if (sent.notKnown) throw new NotDone('It is not known whether anybody was sent the new one.')
    return {
      title,
      notSentTo: await inTurn(async () => {
        const now = await asItIsNow(identity, old)
        return now.standing.is === 'cancelled' ? [] : (await cancel(identity, now, message)).notSentTo
      }),
    }
  } catch (failed) {
    return { title, notSentTo: [], failed }
  }
}
