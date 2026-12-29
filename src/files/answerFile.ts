import type { HomebaseFile, UploadFileMetadata } from '@homebase-id/js-lib/core'
import { stringGuidsEqual } from '@homebase-id/js-lib/helpers'
import type { EnvelopeSignature } from '../envelope'
import type { Contract } from './contractFile'
import { ownFile } from './ownFile'

// A signer's answer to a contract is a file of its own, sent to the organizer only. The signer keeps their copy, which
// is how their app knows what they answered

export const answerFileType = 4102
export const maxNote = 1000

export type AnswerContent = { answer: 'signed'; signature: EnvelopeSignature } | { answer: 'declined'; note?: string }

// An answer as it was read. Whoever is connected may leave one in the drive: the signature is as it came, checked by nobody
export interface Answer {
  fileId: string
  created: number
  from: string // the identity that sent it, as the reader's own identity says; the reader for one of their own
  contractId: string // the unique id of the contract
  answer: 'signed' | 'declined'
  note?: string
  signature?: object
}

export const answerMetadata = (contractId: string, content: AnswerContent): UploadFileMetadata =>
  ownFile({ fileType: answerFileType, groupId: contractId, uniqueId: crypto.randomUUID(), content: JSON.stringify(content) })

// A file of the app's drive as a query gives it, its content opened. Throws for one that is no answer
export function answerOf(file: HomebaseFile): Answer {
  const noAnswer = (why: string) => new Error(`The file ${file.fileId} is no answer: ${why}`)

  let content: { answer?: unknown; note?: unknown; signature?: unknown } | null
  try {
    content = JSON.parse(file.fileMetadata.appData.content)
  } catch {
    throw noAnswer('its content is not JSON')
  }
  const { answer, note, signature } = content ?? {}
  const { senderOdinId: from, created, appData } = file.fileMetadata
  if (!from) throw noAnswer('it does not say who sent it')
  if (!appData.groupId) throw noAnswer('it does not say which contract it answers')
  if (answer !== 'signed' && answer !== 'declined') throw noAnswer('it says neither signed nor declined')
  if (note !== undefined && typeof note !== 'string') throw noAnswer('its note is not text')

  const answered: Answer = { fileId: file.fileId, created, from, contractId: appData.groupId, answer, note }
  if (answer === 'declined') return answered
  if (typeof signature !== 'object' || signature === null) throw noAnswer('it says signed, and holds no signature')
  return { ...answered, signature }
}

type OfContract = Pick<Contract, 'uniqueId'>
export const isAnswerTo = (contract: OfContract, answer: Answer): boolean => stringGuidsEqual(answer.contractId, contract.uniqueId)

// What somebody answered last: who declined may still have signed
export const lastAnswerOf = (who: string, contract: OfContract, answers: Answer[]): Answer | undefined =>
  answers
    .filter((answer) => answer.from === who && isAnswerTo(contract, answer))
    .reduce<Answer | undefined>((last, answer) => (last && last.created >= answer.created ? last : answer), undefined)
