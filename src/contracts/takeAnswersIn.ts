import { askForKey, keyAnswerInWords, whoseIs } from '../check/checkEnvelope'
import { addSignature, canonicalJson, EnvelopeRefused, withoutSignatureOf, type CurrentKeyOf, type EnvelopeSignature, type SignedEnvelope } from '../envelope'
import { readTime } from '../envelope/time'
import { isAnswerTo, type Answer } from '../files/answerFile'
import type { Contract } from '../files/contractFile'
import { ContractChanged, NotKnown } from '../files/refusal'
import { once } from '../once'
import { oneLine } from '../people/name'
import { isUnderstood } from './openContract'
import { whyNotWithdrawn } from './withdrawal'

// An answer that says signed or withdrawn, and does not count
export interface Unusable {
  from: string
  reason: string // the end of a sentence
  notNow: boolean // it could not be read, or whether the key is theirs could not be asked: the next reading asks again
}

// An answer that was deleted, and changed nothing
export interface Unused {
  fileId: string
  from: string
  what: 'signature' | 'withdrawal'
  reason: string // the end of a sentence
}

// What came of the answers to one contract
export interface TakenIn {
  unusable: Unusable[]
  tooLate?: Pick<Answer, 'from' | 'note'>[] // withdrawals that came after the contract was closed: they change nothing
  unused?: Unused[]
  isChanged?: true // the contract
  failed?: unknown
}

// What the organizer is told of it
export type OfTheAnswers = Pick<TakenIn, 'unusable' | 'tooLate' | 'unused'> & { failed?: string }

// What a reading tells, by the file id of the contract, with what was deleted at those before it: that comes once
export function withUnused(before: Record<string, OfTheAnswers>, told: Record<string, OfTheAnswers>): Record<string, OfTheAnswers> {
  const all = { ...told }
  for (const [fileId, { unused = [] }] of Object.entries(before)) {
    if (!unused.length) continue
    const now = told[fileId] ?? { unusable: [] }
    all[fileId] = { ...now, unused: [...unused.filter((one) => !now.unused?.some((other) => other.fileId === one.fileId)), ...(now.unused ?? [])] }
  }
  return all
}

// What changes of a contract by its answers
type Signatures = { envelope: SignedEnvelope; withdrawn?: Contract['withdrawn'] }

export interface Steps {
  envelopeOf: (contract: Contract) => Promise<SignedEnvelope>
  withdrawalOf: (answer: Answer) => Promise<SignedEnvelope>
  publishedKeyOf: CurrentKeyOf
  store: (contract: Contract, change: Signatures) => Promise<void>
  remove: (answer: Answer) => Promise<void>
}

/**
 * Takes in the signatures that were sent for the contracts this identity organizes, and takes out those that were withdrawn, one
 * contract after the other. What goes wrong with one leaves the others. Gives what came of it by the file id of the contract, for those
 * with such an answer. A decline stays where it is, and so does a signature that comes for a contract that is cancelled.
 */
export async function takeAnswersIn(contracts: Contract[], answers: Answer[], identity: string, steps: Steps): Promise<Map<string, TakenIn>> {
  const publishedKeyOf = once(steps.publishedKeyOf)
  const came = new Map<string, TakenIn>()
  for (const contract of contracts.filter((one) => one.from === identity && !one.unreadable && !one.isLocked)) {
    const these = answers.filter((one) => isAnswerTo(contract, one) && ((one.answer === 'signed' && !contract.cancelled) || one.answer === 'withdrawn'))
    // A withdrawal that was taken in stays, and has nothing more to take out
    if (!these.some((one) => one.answer === 'signed' || contract.signed.includes(one.from))) continue
    try {
      came.set(contract.fileId, await takeIn(contract, these, { ...steps, publishedKeyOf }))
    } catch (failed) {
      // Another tab or device changed the contract, or whether this one did is not known: nothing was deleted, and the next reading does it
      const isLater = failed instanceof ContractChanged || failed instanceof NotKnown
      came.set(contract.fileId, { unusable: [], failed: isLater ? undefined : failed })
    }
  }
  return came
}

// The answers to one contract, that say signed or withdrawn
export async function takeIn(contract: Contract, answers: Answer[], steps: Steps): Promise<TakenIn> {
  const stored = await steps.envelopeOf(contract)

  // All at once, so that several identities that do not answer take no longer than one
  const asTheyCame = answers.toSorted((a, b) => a.created - b.created)
  if (stored.NotariusPublicus.length) return afterClosing(asTheyCame, stored, steps)
  const looked = await Promise.all(asTheyCame.map(async (answer) => ({ answer, is: await lookAt(answer, stored, steps) })))

  // Then one after the other, by when each was signed: that is the word of who signed both about their own order. As they came when it says nothing
  let now: Signatures = { envelope: stored, withdrawn: contract.withdrawn }
  const notTaken = looked.flatMap(({ answer, is }) => ('why' in is ? [{ answer, why: is.why }] : []))
  // What cannot be read now may be a withdrawal: what came after it from the same person waits for it
  const isWaiting = ({ from, created }: Answer) => notTaken.some(({ answer, why }) => why.notNow && answer.from === from && answer.created < created)
  const inOrder = looked
    .flatMap(({ answer, is }) => ('why' in is || isWaiting(answer) ? [] : [{ answer, signature: is }]))
    .toSorted((a, b) => readTime(a.signature.TimeStamp)! - readTime(b.signature.TimeStamp)!)
  const taken: Answer[] = []
  const signatures = new Map(inOrder.map(({ answer, signature }) => [answer, signature]))
  for (const { answer, signature } of inOrder) {
    const after = await orWhy(async () => (answer.answer === 'withdrawn' ? withoutTheirs(signature, now) : withTheirs(signature, now, steps.publishedKeyOf)))
    if ('why' in after) notTaken.push({ answer, why: after.why })
    else {
      now = after
      taken.push(answer)
    }
  }

  // First the contract, and only when that is stored the answers: until then they are the only copy of the signatures here
  const isChanged = canonicalJson(now.envelope) !== canonicalJson(stored)
  if (isChanged) await steps.store(contract, now)

  // Of who signed again the one before is nothing any more. A withdrawal with another key is told until they signed after it: were it
  // the key that is not known here yet, it would be lost
  const counts = notTaken.some(({ why }) => why.isOld) ? await whoCounts(now.envelope, steps.publishedKeyOf) : []
  const isOver = ({ answer, why }: (typeof notTaken)[number]) =>
    !!why.isOld && (answer.answer === 'signed' ? counts.includes(answer.from) : taken.some((one) => one.from === answer.from && one.created > answer.created))
  const isSignedNow = ({ from }: Answer) => now.envelope.Signatures.some((one) => one.Identity === from)
  const over = notTaken.filter(isOver)
  const done = taken.filter((answer) => isSignedNow(answer) || !isLastWithdrawal(answer, taken))
  await removeInOrder([...over.map(({ answer }) => answer), ...done], steps)
  const isUsed = (answer: Answer): boolean => {
    const signature = signatures.get(answer)!
    return answer.answer === 'withdrawn' ? now.withdrawn?.[answer.from] === signature.TimeStamp : isIn(stored, signature) || isIn(now.envelope, signature)
  }
  const unused = [
    ...over.map(({ answer, why }) => unusedFor(answer, answer.answer === 'signed' ? 'it is with an earlier key, and they have signed again since' : why.reason)),
    ...done.filter((answer) => !isUsed(answer)).map((answer) => unusedFor(answer, answer.answer === 'withdrawn' ? 'they signed after it' : 'they withdrew after it')),
  ]
  const unusable = notTaken.filter((one) => !isOver(one)).map(({ answer: { from }, why: { reason, notNow } }) => ({ from, reason, notNow }))
  return { unusable, ...(unused.length > 0 && { unused }), ...(isChanged && { isChanged }) }
}

// It changes nothing any more: no signature is added, and none is taken out. A withdrawal stays, and is told, if it is one; nobody is asked
// for the key of it
async function afterClosing(answers: Answer[], stored: SignedEnvelope, steps: Steps): Promise<TakenIn> {
  const withdrawals = answers.filter((answer) => isLastWithdrawal(answer, answers))
  const notOpened = answers.filter((answer) => answer.answer === 'signed' && !answer.signature)
  const over = answers.filter((answer) => !withdrawals.includes(answer) && !notOpened.includes(answer))
  await removeInOrder(over, steps)
  const unused = over.filter(({ signature }) => !stored.Signatures.some((one) => one.Signature === (signature as Partial<EnvelopeSignature>)?.Signature)).map((answer) => unusedFor(answer, 'the contract is closed'))
  const came: Required<Pick<TakenIn, 'unusable' | 'tooLate'>> = { unusable: notOpened.map(({ from }) => ({ from, ...doesNotOpen })), tooLate: [] }
  for (const answer of withdrawals) {
    const { from, note } = answer
    const signature = await orWhy(() => signatureOfWithdrawal(answer, stored, steps))
    if ('why' in signature) came.unusable.push({ from, ...signature.why })
    else came.tooLate.push({ from, note })
  }
  return { ...came, ...(unused.length > 0 && { unused }) }
}

const doesNotOpen = { reason: 'it does not open in this browser', notNow: true }
const unusedFor = ({ fileId, from, answer }: Answer, reason: string): Unused => ({ fileId, from, what: answer === 'withdrawn' ? 'withdrawal' : 'signature', reason })

const isLastWithdrawal = (answer: Answer, among: Answer[]) => answer.answer === 'withdrawn' && answer === among.findLast((one) => one.from === answer.from)

// Of each person the oldest goes first, and none after one that stays: a withdrawal that outlived the signature after it would take that
// out with the next reading
async function removeInOrder(answers: Answer[], { remove }: Steps): Promise<void> {
  const ofOne = async (who: string) => {
    for (const answer of answers) if (answer.from === who) await remove(answer)
  }
  await Promise.all(
    [...new Set(answers.map((one) => one.from))].map((who) => ofOne(who).catch((e) => console.error('An answer stays, and is deleted at the next reading:', e))),
  )
}

// Those of the signers whose signature is with the key they publish now
async function whoCounts({ Signatures: signatures }: SignedEnvelope, publishedKeyOf: CurrentKeyOf): Promise<string[]> {
  const keys = await Promise.all(signatures.map((signature) => askForKey(publishedKeyOf, signature)))
  return signatures.filter((_, i) => keys[i].is === 'published').map((signature) => signature.Identity)
}

type WhyNot = Omit<Unusable, 'from'> & { isOld?: boolean } // with another key than they publish now

// The signature that an answer holds, over the contract or over a withdrawal from it; or why the answer does not count, by itself. What it
// holds first, and only then the key
async function lookAt(answer: Answer, stored: SignedEnvelope, steps: Steps): Promise<EnvelopeSignature | { why: WhyNot }> {
  const never = (reason: string) => ({ why: { reason, notNow: false } })
  return orWhy(async () => {
    if (answer.answer === 'signed' && !answer.signature) return { why: doesNotOpen }
    const signature = answer.answer === 'withdrawn' ? await signatureOfWithdrawal(answer, stored, steps) : (answer.signature as EnvelopeSignature)
    if ('why' in signature) return signature
    if (signature.Identity !== answer.from) return never('the signature in it is not in their name')
    if (!isUnderstood(signature)) return never('the signature in it is given in a role, and this app knows none')
    if (isIn(stored, signature)) return signature
    if (answer.answer === 'signed') await addSignature(withoutSignatureOf(stored, answer.from), signature)

    const key = await askForKey(steps.publishedKeyOf, signature)
    if (key.is === 'published') return signature
    const [isOld, words] = [key.is === 'another', keyAnswerInWords(answer.from, key)]
    return { why: { reason: isOld && answer.answer === 'signed' ? `${words}, so they have to sign again` : words, notNow: whoseIs(key) === 'not checked', isOld } }
  })
}

async function signatureOfWithdrawal(answer: Answer, { Envelope: contract }: SignedEnvelope, { withdrawalOf }: Steps): Promise<EnvelopeSignature | { why: WhyNot }> {
  const withdrawal = await withdrawalOf(answer).catch((e) => {
    if (e instanceof EnvelopeRefused) throw e
    console.error(`The withdrawal of ${answer.from} cannot be read now:`, e)
  })
  if (!withdrawal) return { why: { reason: 'the withdrawal in it could not be read', notNow: true } }
  const reason = await whyNotWithdrawn(withdrawal, answer.from, contract)
  return reason ? { why: { reason, notNow: false } } : withdrawal.Signatures[0]
}

const isIn = ({ Signatures: signatures }: SignedEnvelope, signature: EnvelopeSignature): boolean => {
  const text = canonicalJson(signature)
  return signatures.some((one) => canonicalJson(one) === text)
}

const isBefore = (one: string, other: string): boolean => readTime(one)! < readTime(other)!

// With a signature that was given: the same when it is in there already, or when they withdrew after they gave it. It takes the place of one
// with another key than its signer publishes now
async function withTheirs(signature: EnvelopeSignature, { envelope, withdrawn }: Signatures, publishedKeyOf: CurrentKeyOf): Promise<Signatures> {
  const { Identity: who, TimeStamp: time } = signature
  if (isIn(envelope, signature) || (withdrawn?.[who] && isBefore(time, withdrawn[who]))) return { envelope, withdrawn }
  const before = envelope.Signatures.find((one) => one.Identity === who)
  const isOld = !!before && (await askForKey(publishedKeyOf, before)).is === 'another'
  return { envelope: await addSignature(isOld ? withoutSignatureOf(envelope, who) : envelope, signature), withdrawn }
}

// Without the one that they took back, which the others are told. The same when they signed again after it
const withoutTheirs = ({ Identity: who, TimeStamp: time }: EnvelopeSignature, { envelope, withdrawn }: Signatures): Signatures =>
  envelope.Signatures.some((one) => one.Identity === who && isBefore(time, one.TimeStamp))
    ? { envelope, withdrawn }
    : { envelope: withoutSignatureOf(envelope, who), withdrawn: { ...withdrawn, [who]: time } }

// What the format refuses is an answer that does not count; anything else is a failure
async function orWhy<Done>(work: () => Promise<Done>): Promise<Done | { why: WhyNot }> {
  try {
    return await work()
  } catch (e) {
    if (!(e instanceof EnvelopeRefused)) throw e
    return { why: { reason: oneLine(e.message), notNow: false } }
  }
}
