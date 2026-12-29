import { askForKey, keyAnswerInWords, whoseIs } from '../check/checkEnvelope'
import {
  addSignature,
  canonicalJson,
  EnvelopeRefused,
  readSignedEnvelope,
  withoutSignatureOf,
  type CurrentKeyOf,
  type EnvelopeSignature,
  type SignedEnvelope,
} from '../envelope'
import { isAnswerTo, type Answer } from '../files/answerFile'
import type { Contract } from '../files/contractFile'
import type { SentTo } from '../files/drive'
import { ContractChanged, NotKnown } from '../files/refusal'
import { oneLine } from '../people/name'
import { isUnderstood } from './openContract'
import { notSignedYet } from './standing'

// An answer that says signed, and does not count
export interface Unusable {
  from: string
  reason: string // the end of a sentence
  notNow: boolean // whether the key is theirs could not be asked: the next reading asks again
}

// What came of the answers to one contract
export interface TakenIn {
  unusable: Unusable[]
  sent?: SentTo // the changed contract. None when it was not changed
  failed?: unknown
}

// What the organizer is told of it
export type OfTheAnswers = Pick<TakenIn, 'unusable'> & { failed?: string }

export interface Steps {
  envelopeOf: (contract: Contract) => Promise<Uint8Array>
  publishedKeyOf: CurrentKeyOf
  store: (contract: Contract, envelope: SignedEnvelope, signed: string[]) => Promise<SentTo> // signed are those whose signature counts
  remove: (answer: Answer) => Promise<void>
}

/**
 * Takes in the signatures that were sent for the contracts this identity organizes, one contract after the other. What
 * goes wrong with one leaves the others. Gives what came of it by the file id of the contract, for those with an answer
 * that says signed. A decline stays where it is, and so does what comes for a contract that is cancelled.
 */
export async function takeAnswersIn(contracts: Contract[], answers: Answer[], identity: string, steps: Steps): Promise<Map<string, TakenIn>> {
  // An identity is asked once, however many answers it left
  const asked = new Map<string, ReturnType<CurrentKeyOf>>()
  const publishedKeyOf: CurrentKeyOf = (signer) => {
    if (!asked.has(signer)) asked.set(signer, steps.publishedKeyOf(signer))
    return asked.get(signer)!
  }

  const came = new Map<string, TakenIn>()
  for (const contract of contracts.filter((one) => one.from === identity && !one.cancelled && !one.unreadable && !one.isLocked)) {
    const signed = answers.filter((answer) => answer.answer === 'signed' && answer.from !== identity && isAnswerTo(contract, answer))
    if (!signed.length) continue
    try {
      came.set(contract.fileId, await takeIn(contract, signed, { ...steps, publishedKeyOf }))
    } catch (failed) {
      // Another tab or device changed the contract, or whether this one did is not known: nothing was deleted, and the next reading does it
      const isLater = failed instanceof ContractChanged || failed instanceof NotKnown
      came.set(contract.fileId, { unusable: [], failed: isLater ? undefined : failed })
    }
  }
  return came
}

async function takeIn(contract: Contract, answers: Answer[], steps: Steps): Promise<TakenIn> {
  const stored = await readSignedEnvelope(await steps.envelopeOf(contract))

  // All at once, so that several identities that do not answer take no longer than one. Then one after the other, as each
  // signature is added to the envelope that has those before
  const inOrder = answers.toSorted((a, b) => a.created - b.created)
  const whyNot = await Promise.all(inOrder.map((answer) => whyNotUsable(answer, stored, steps.publishedKeyOf)))

  let signed = stored
  const taken: Answer[] = []
  const notTaken: { answer: Answer; why: WhyNot }[] = []
  for (const [i, answer] of inOrder.entries()) {
    const why = whyNot[i] ?? (await refusedOr(async () => void (signed = await withSignatureOf(answer, signed, steps.publishedKeyOf))))
    if (why) notTaken.push({ answer, why })
    else taken.push(answer)
  }

  // First the contract, and only when that is stored the answers: until then they are the only copy of the signatures here
  const counts = await whoCounts(signed, steps.publishedKeyOf)
  const isComplete = notSignedYet(contract).length === 0 // and stays so, whoever has another key since
  const sent = signed === stored ? undefined : await steps.store(contract, signed, isComplete ? contract.signed : counts)
  // Of who signed again the one before is nothing any more
  const isOver = ({ answer, why }: (typeof notTaken)[number]) => !!why.isOld && counts.includes(answer.from)
  const over = notTaken.filter(isOver).map(({ answer }) => answer)
  await Promise.all(
    [...taken, ...over].map((answer) => steps.remove(answer).catch((e) => console.error('An answer stays, and is deleted at the next reading:', e))),
  )
  const unusable = notTaken.filter((one) => !isOver(one)).map(({ answer: { from }, why: { reason, notNow } }) => ({ from, reason, notNow }))
  return { unusable, sent }
}

// Those of the signers whose signature is with the key they publish now
export async function whoCounts({ Signatures: signatures }: SignedEnvelope, publishedKeyOf: CurrentKeyOf): Promise<string[]> {
  const keys = await Promise.all(signatures.map((signature) => askForKey(publishedKeyOf, signature)))
  return signatures.filter((_, i) => keys[i].is === 'published').map((signature) => signature.Identity)
}

type WhyNot = Omit<Unusable, 'from'> & { isOld?: boolean } // with another key than they publish now

// Why the signature of an answer does not count, by itself. The signature first, and only then the key
async function whyNotUsable(answer: Answer, stored: SignedEnvelope, publishedKeyOf: CurrentKeyOf): Promise<WhyNot | undefined> {
  const signature = answer.signature as EnvelopeSignature
  if (signature.Identity !== answer.from) return { reason: 'the signature in it is not in their name', notNow: false }
  if (!isUnderstood(signature)) return { reason: 'the signature in it is given in a role, and this app knows none', notNow: false }

  return refusedOr(async () => {
    if (isIn(stored, signature)) return undefined
    await addSignature(withoutSignatureOf(stored, answer.from), signature)
    const key = await askForKey(publishedKeyOf, signature)
    if (key.is === 'published') return undefined
    const isOld = key.is === 'another'
    return { reason: isOld ? `${keyAnswerInWords(answer.from, key)}, so they have to sign again` : keyAnswerInWords(answer.from, key), notNow: whoseIs(key) === 'not checked', isOld }
  })
}

const isIn = ({ Signatures: signatures }: SignedEnvelope, signature: EnvelopeSignature): boolean => {
  const text = canonicalJson(signature)
  return signatures.some((one) => canonicalJson(one) === text)
}

// The envelope with the signature of the answer: the same one when it is in there already. It takes the place of one with
// another key than its signer publishes now
async function withSignatureOf(answer: Answer, signed: SignedEnvelope, publishedKeyOf: CurrentKeyOf): Promise<SignedEnvelope> {
  const signature = answer.signature as EnvelopeSignature
  if (isIn(signed, signature)) return signed
  const before = signed.Signatures.find((one) => one.Identity === answer.from)
  const isOld = !!before && (await askForKey(publishedKeyOf, before)).is === 'another'
  return addSignature(isOld ? withoutSignatureOf(signed, answer.from) : signed, signature)
}

// What the format refuses is an answer that does not count; anything else is a failure
async function refusedOr(work: () => Promise<WhyNot | undefined>): Promise<WhyNot | undefined> {
  try {
    return await work()
  } catch (e) {
    if (!(e instanceof EnvelopeRefused)) throw e
    return { reason: oneLine(e.message), notNow: false }
  }
}
