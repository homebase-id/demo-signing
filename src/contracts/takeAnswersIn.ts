import { askForKey, keyAnswerInWords } from '../check/checkEnvelope'
import {
  addSignature,
  canonicalJson,
  EnvelopeRefused,
  readSignedEnvelope,
  type CurrentKeyOf,
  type EnvelopeSignature,
  type SignedEnvelope,
} from '../envelope'
import { isAnswerTo, type Answer } from '../files/answerFile'
import type { Contract } from '../files/contractFile'
import { ContractChanged } from '../files/refusal'

// An answer that says signed, and does not count
export interface Unusable {
  from: string
  reason: string // the end of a sentence
  notNow: boolean // whether the key is theirs could not be asked: the next reading asks again
}

// What came of the answers to one contract
export interface TakenIn {
  unusable: Unusable[]
  notSentTo?: string[] // who was not sent the changed contract. None when it was not changed
  failed?: unknown
}

// What the organizer is told of it
export type OfTheAnswers = Pick<TakenIn, 'unusable'> & { failed?: string }

export interface Steps {
  envelopeOf: (contract: Contract) => Promise<Uint8Array>
  publishedKeyOf: CurrentKeyOf
  store: (contract: Contract, signed: SignedEnvelope) => Promise<string[]> // gives those it is not sent to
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
  for (const contract of contracts.filter((one) => one.from === identity && !one.cancelled)) {
    const signed = answers.filter((answer) => answer.answer === 'signed' && answer.from !== identity && isAnswerTo(contract, answer))
    if (!signed.length) continue
    try {
      came.set(contract.fileId, await takeIn(contract, signed, { ...steps, publishedKeyOf }))
    } catch (failed) {
      // Another tab or device changed the contract: nothing was deleted, and the next reading does it
      came.set(contract.fileId, { unusable: [], failed: failed instanceof ContractChanged ? undefined : failed })
    }
  }
  return came
}

async function takeIn(contract: Contract, answers: Answer[], steps: Steps): Promise<TakenIn> {
  const stored = await readSignedEnvelope(await steps.envelopeOf(contract))

  let signed = stored
  const taken: Answer[] = []
  const unusable: Unusable[] = []
  for (const answer of answers.toSorted((a, b) => a.created - b.created)) {
    const checked = await withSignatureOf(answer, signed, steps.publishedKeyOf)
    if ('signed' in checked) {
      signed = checked.signed
      taken.push(answer)
    } else unusable.push({ from: answer.from, ...checked })
  }

  // First the contract, and only when that is stored the answers: until then they are the only copy of the signatures here
  const notSentTo = signed === stored ? undefined : await steps.store(contract, signed)
  for (const answer of taken) await steps.remove(answer).catch((e) => console.error('An answer stays, and is deleted at the next reading:', e))
  return { unusable, notSentTo }
}

// The envelope with the signature of the answer: the same one when it is in there already
async function withSignatureOf(
  answer: Answer,
  signed: SignedEnvelope,
  publishedKeyOf: CurrentKeyOf,
): Promise<{ signed: SignedEnvelope } | Omit<Unusable, 'from'>> {
  const signature = answer.signature as EnvelopeSignature
  if (signature.Identity !== answer.from) return { reason: 'the signature in it is not in their name', notNow: false }

  try {
    const text = canonicalJson(signature)
    if (signed.Signatures.some((one) => canonicalJson(one) === text)) return { signed }

    const added = await addSignature(signed, signature)
    const key = await askForKey(publishedKeyOf, signature)
    if (key.is === 'published') return { signed: added }
    return { reason: keyAnswerInWords(answer.from, key), notNow: key.is !== 'another' && key.is !== 'none published' }
  } catch (e) {
    if (!(e instanceof EnvelopeRefused)) throw e
    return { reason: e.message, notNow: false }
  }
}
