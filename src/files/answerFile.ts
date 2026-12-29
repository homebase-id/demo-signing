import type { HomebaseFile, PayloadFileHeader } from '@homebase-id/js-lib/core'
import { stringGuidsEqual } from '@homebase-id/js-lib/helpers'
import type { EnvelopeSignature, SignedEnvelope } from '../envelope'
import { isIdentity } from '../envelope/identity'
import { cut, inLines, oneLine } from '../people/name'
import { envelopeKey, storedEnvelope, type Contract } from './contractFile'
import { newKey, ownFile, payloadOf, saidIn, type FileUpload } from './ownFile'

// A signer's answer to a contract is a file of its own, sent to the organizer only. The signer keeps their copy, which
// is how their app knows what they answered

export const answerFileType = 4102
export const maxNote = 1000

// The checks a contract can fail, and so why the app of who it was sent to rejected it. Nobody writes anything else: what is
// said of each is this app's own words, at both ends
const because = {
  'not shown': 'whoever signs it also signs something this app does not show',
  'no contract': 'what is signed with it is no contract',
  broken: 'it cannot be read, or its parts do not belong together',
  'too large': 'it is larger than this app lets anybody send',
  'another organizer': 'its organizer is not who sent it',
  'not a signer': 'it was sent to somebody who does not sign it',
  signature: 'a signature in it does not hold, or is by somebody who does not sign it',
  document: 'a document that came is not the one it names',
}
export type Reason = keyof typeof because
export const reasonInWords = (reason: Reason) => because[reason]

export type AnswerContent =
  // What the signer keeps, whatever becomes of the contract: the envelope, which is a payload, and the message they were told with it
  | { answer: 'signed'; signature: EnvelopeSignature; envelope: SignedEnvelope; message?: string; confirmed?: string }
  | { answer: 'declined'; note?: string }
  | { answer: 'withdrawn'; withdrawal: SignedEnvelope; note?: string } // what they signed before (contracts/withdrawal.ts)
  | { answer: 'rejected'; reason: Reason; title: string; organizer: string } // the contract itself is gone then

// An answer as it was read. Whoever is connected may leave one in the drive: the signature is as it came, checked by nobody
export interface Answer {
  fileId: string
  created: number
  from: string // the identity that sent it, as the reader's own identity says; the reader for one of their own
  contractId: string // the unique id of the contract
  answer: AnswerContent['answer']
  note?: string
  signature?: object
  // Of the reader's own that say signed: what they signed, with every signature that was there and theirs. None when it can't be
  // read now, which makes it no less signed
  signed?: SignedEnvelope
  message?: string // that lay beside it then
  confirmed?: string // the signature of the closure that everybody's key was confirmed of: nobody is asked about that contract again
  withdrawal?: PayloadFileHeader // the file, of one that says withdrawn: its payload is the withdrawal, which is read when it is looked at
  rejected?: Pick<Contract, 'title'> & { reason: Reason; organizer: string }
}

export async function answerUpload(contractId: string, answer: AnswerContent): Promise<FileUpload> {
  const fileKey = newKey()
  const content = JSON.stringify({ ...answer, envelope: undefined, withdrawal: undefined })
  const envelope = answer.answer === 'signed' ? answer.envelope : answer.answer === 'withdrawn' ? answer.withdrawal : undefined
  return {
    fileKey,
    metadata: ownFile({ fileType: answerFileType, groupId: contractId, uniqueId: crypto.randomUUID(), content }),
    payloads: envelope ? [payloadOf(envelopeKey, (await storedEnvelope(envelope, fileKey)).payload)] : [],
  }
}

// A file of the app's drive as a query gives it, its content opened. Throws for one that is no answer
export function answerOf(file: HomebaseFile): Answer {
  const noAnswer = (why: string) => new Error(`The file ${file.fileId} is no answer: ${why}`)
  const { answer, note, signature, message, confirmed, reason, title, organizer } = saidIn<'answer' | 'note' | 'signature' | 'message' | 'confirmed' | 'reason' | 'title' | 'organizer'>(file, noAnswer)
  const { senderOdinId: from, created, appData, payloads } = file.fileMetadata
  if (!from) throw noAnswer('it does not say who sent it')
  if (!appData.groupId) throw noAnswer('it does not say which contract it answers')
  if (answer !== 'signed' && answer !== 'declined' && answer !== 'withdrawn' && answer !== 'rejected')
    throw noAnswer('it says neither signed, declined, withdrawn nor rejected')
  if (note !== undefined && typeof note !== 'string') throw noAnswer('its note is not text')
  if (message !== undefined && typeof message !== 'string') throw noAnswer('its message is not text')

  const answered: Answer = { fileId: file.fileId, created, from, contractId: appData.groupId, answer, note: note === undefined ? undefined : inLines(note) }
  if (answer === 'declined') return answered
  if (answer === 'rejected') {
    if (typeof reason !== 'string' || !Object.hasOwn(because, reason)) throw noAnswer('its reason is none there is')
    if (typeof title !== 'string' || typeof organizer !== 'string' || !isIdentity(organizer)) throw noAnswer('it does not say which contract was rejected')
    return { ...answered, note: undefined, rejected: { reason: reason as Reason, title: cut(oneLine(title)), organizer } }
  }
  if (answer === 'signed' && (typeof signature !== 'object' || signature === null)) throw noAnswer('it says signed, and holds no signature')
  if (!payloads?.some((payload) => payload.key === envelopeKey)) throw noAnswer(`it says ${answer}, and not what`)
  if (answer === 'withdrawn') return { ...answered, withdrawal: file }
  return { ...answered, signature: signature as object, message: message && inLines(message), ...(typeof confirmed === 'string' && { confirmed }) }
}

// Of a file of the reader's own that does not open: only one that says signed, or that says so no more, has a payload
export function signedAnswerOf({ fileId, fileMetadata: { created, senderOdinId: from, appData, payloads } }: HomebaseFile): Answer | undefined {
  if (!from || !appData.groupId || !payloads?.some((payload) => payload.key === envelopeKey)) return undefined
  return { fileId, created, from, contractId: appData.groupId, answer: 'signed' }
}

type OfContract = Pick<Contract, 'uniqueId'>
export const isAnswerTo = (contract: OfContract, answer: Answer): boolean => stringGuidsEqual(answer.contractId, contract.uniqueId)

// What somebody answered last: who declined may still have signed
export const lastAnswerOf = (who: string, contract: OfContract, answers: Answer[]): Answer | undefined =>
  answers
    .filter((answer) => answer.from === who && isAnswerTo(contract, answer))
    .reduce<Answer | undefined>((last, answer) => (last && last.created >= answer.created ? last : answer), undefined)

// The answers with what the reader signed, whatever became of the contract since: that is never taken from them. Somebody else can
// send a contract of the same id, which is another one, but for as long as it can't be read whose the one was that they signed
export const allSignedBy = (reader: string, contract: Pick<Contract, 'uniqueId' | 'from'>, answers: Answer[]): Answer[] =>
  answers.filter(
    (one) => one.from === reader && isAnswerTo(contract, one) && one.answer === 'signed' && (!one.signed || one.signed.Envelope.AdditionalInfo?.organizer === contract.from),
  )

// The last of them
export const signedBy = (reader: string, contract: Pick<Contract, 'uniqueId' | 'from'>, answers: Answer[]): Answer | undefined =>
  lastAnswerOf(reader, contract, allSignedBy(reader, contract, answers))

// The answer with which somebody took back the signature they gave last. None when they signed again since
export function withdrawnBy(who: string, contract: OfContract, answers: Answer[]): Answer | undefined {
  const last = lastAnswerOf(who, contract, answers.filter(({ answer }) => answer === 'signed' || answer === 'withdrawn'))
  return last?.answer === 'withdrawn' ? last : undefined
}

// They signed it, and what they kept of it can't be read now
export const isNotRead = (kept: Answer | undefined): boolean => !!kept && !kept.signed
