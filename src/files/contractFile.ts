import {
  SecurityGroupType,
  type HomebaseFile,
  type PayloadFileHeader,
  type PayloadFileWithManualEncryption,
  type UploadFileMetadata,
} from '@homebase-id/js-lib/core'
import { readTime, timeExample } from '../envelope/time'
import type { EncryptedPayload } from './encryptPayload'

// One contract is one uploaded file: a payload for each of its documents, and one for the signed envelope. Everybody
// on it has a copy, of the same unique id

export const contractFileType = 4101
export const envelopeKey = 'envelope'
// file0001 to file0005: the identity takes a payload key of 8 to 10 characters
export const payloadKeyOf = (index: number) => `file${String(index + 1).padStart(4, '0')}`

// The identity stores a payload's descriptor readable, so no file's own type goes there
export const fileContentType = 'application/octet-stream'
export const envelopeContentType = 'application/json'

// What the list shows of a contract, so that it need not read the envelope. It is encrypted but not signed: a contract
// that is opened goes by its envelope, but for what is here only: the message, and what the organizer did with it since
export interface About {
  title: string
  message: string
  deadline?: string // as the envelope has it
  signers: string[]
  signed: string[] // those of the signers who have signed
  replaces?: { id: string; title: string } // the contract it was made in place of, by its unique id
  reminded?: string // when those who had not signed were last reminded
  cancelled?: { time: string; message: string }
}

export const maxMessage = 1000 // the longest message, with a contract or with its cancelling

export interface StoredFile {
  key: string
  name: string
  size: number
  type: string
}

export interface ContractUpload {
  fileKey: Uint8Array // made here and given to js-lib: every payload is already encrypted with it
  metadata: UploadFileMetadata
  payloads: PayloadFileWithManualEncryption[]
}

export interface Contract extends About {
  fileId: string
  uniqueId: string // the same in everybody's copy: what an answer names
  versionTag: string // of this copy as it was read: what a change of it names
  created: number
  from: string // the identity that sent it, as the reader's own identity says; the reader for one of their own
  files: (StoredFile & { storedLength: number })[] // storedLength is that of the encrypted bytes
  header: PayloadFileHeader // the file as the list gave it: it holds what opens a payload
}

type NamedFile = { name: string; size: number; type: string }

const keyed = (files: NamedFile[]): StoredFile[] => files.map(({ name, size, type }, i) => ({ key: payloadKeyOf(i), name, size, type }))

const contentOf = ({ title, message, deadline, signers, signed, replaces, reminded, cancelled }: About, files: StoredFile[]): string =>
  JSON.stringify({
    title,
    message,
    deadline,
    signers,
    signed,
    replaces,
    reminded,
    cancelled,
    files: files.map(({ key, name, size, type }) => ({ key, name, size, type })),
  })

// The identity takes 10,240 characters of content: this many bytes, padded by AES and written as base64
export const maxContentBytes = 7679

// The most that comes to a contract later, its message in letters of three bytes each
const cancelledAtLength = { time: timeExample, message: '\uffff'.repeat(maxMessage) }

// Whether the content stays small enough, whoever signs it and whatever the organizer does with it
export const contentFits = (about: Omit<About, 'signed' | 'reminded' | 'cancelled'>, files: NamedFile[]): boolean => {
  const atMost = { ...about, signed: about.signers, reminded: timeExample, cancelled: cancelledAtLength }
  return new TextEncoder().encode(contentOf(atMost, keyed(files))).length <= maxContentBytes
}

// What every file of the app's has: it may be sent, only the owner of a copy reads it, and it is encrypted
export const ownFile = (appData: UploadFileMetadata['appData']): UploadFileMetadata => ({
  allowDistribution: true,
  isEncrypted: true,
  accessControlList: { requiredSecurityGroup: SecurityGroupType.Owner },
  appData,
})

const contractMetadata = (uniqueId: string, about: About, files: StoredFile[]) =>
  ownFile({ fileType: contractFileType, uniqueId, content: contentOf(about, files) })

const payloadOf = (key: string, { encrypted, iv, hash }: EncryptedPayload): PayloadFileWithManualEncryption => ({
  key,
  payload: encrypted,
  skipEncryption: true,
  iv,
  hash,
})

export function contractUpload(
  fileKey: Uint8Array,
  uniqueId: string,
  about: About,
  files: { file: NamedFile; payload: EncryptedPayload }[],
  envelope: EncryptedPayload,
): ContractUpload {
  return {
    fileKey,
    metadata: contractMetadata(uniqueId, about, keyed(files.map(({ file }) => file))),
    payloads: [...files.map(({ payload }, i) => payloadOf(payloadKeyOf(i), payload)), payloadOf(envelopeKey, envelope)],
  }
}

// The same contract with something of it changed, and with its new envelope when that is. Its files stay as they are stored
export const contractChange = (contract: Contract, change: Partial<About>, envelope?: EncryptedPayload) => ({
  metadata: { ...contractMetadata(contract.uniqueId, { ...contract, ...change }, contract.files), versionTag: contract.versionTag },
  payloads: envelope ? [payloadOf(envelopeKey, envelope)] : [],
})

const isText = (value: unknown): value is string => typeof value === 'string'
const isTime = (value: unknown): value is string => isText(value) && readTime(value) !== undefined
const isTexts = (value: unknown): value is string[] => Array.isArray(value) && value.every(isText)

const isReplaced = (value: unknown): value is NonNullable<About['replaces']> => {
  const { id, title } = (value ?? {}) as Record<string, unknown>
  return isText(id) && isText(title)
}
const isCancelled = (value: unknown): value is NonNullable<About['cancelled']> => {
  const { time, message } = (value ?? {}) as Record<string, unknown>
  return isTime(time) && isText(message)
}

// A file of the app's drive as a query gives it, its content opened. Throws for one that is no contract: whoever is
// connected may leave a file there
export function contractOf(file: HomebaseFile): Contract {
  const noContract = (why: string) => new Error(`The file ${file.fileId} is no contract: ${why}`)
  const storedLengthOf = (key: string) => file.fileMetadata.payloads?.find((payload) => payload.key === key)?.bytesWritten

  let content: { [name in keyof About | 'files']?: unknown } | null
  try {
    content = JSON.parse(file.fileMetadata.appData.content)
  } catch {
    throw noContract('its content is not JSON')
  }
  const { title, message, deadline, signers, signed, replaces, reminded, cancelled, files } = content ?? {}
  const { senderOdinId: from, versionTag, appData } = file.fileMetadata
  if (!isText(from) || !from) throw noContract('it does not say who sent it')
  if (!appData.uniqueId) throw noContract('it has no unique id')
  if (!isText(title) || !isText(message)) throw noContract('its content has no title or no message')
  if (deadline !== undefined && !isTime(deadline)) throw noContract('its deadline is not a time')
  if (!isTexts(signers) || !isTexts(signed) || signers.length < 1) throw noContract('its content does not say who signs')
  if (replaces !== undefined && !isReplaced(replaces)) throw noContract('it does not say which contract it replaces')
  if (reminded !== undefined && !isTime(reminded)) throw noContract('its reminder is not a time')
  if (cancelled !== undefined && !isCancelled(cancelled)) throw noContract('it does not say when it was cancelled, or with what message')
  if (!Array.isArray(files) || files.length < 1) throw noContract('its content lists no files')
  if (storedLengthOf(envelopeKey) === undefined) throw noContract('it has no envelope')

  return {
    fileId: file.fileId,
    uniqueId: appData.uniqueId,
    versionTag,
    created: file.fileMetadata.created,
    from,
    title,
    message,
    deadline,
    signers,
    signed,
    replaces,
    reminded,
    cancelled,
    files: files.map((entry: Partial<StoredFile> | null) => {
      const { key, name, size, type } = entry ?? {}
      if (!isText(key) || !isText(name) || typeof size !== 'number' || !isText(type))
        throw noContract('its content lists something that is not a file')
      const storedLength = storedLengthOf(key)
      if (storedLength === undefined) throw noContract(`it has no payload ${key}`)
      return { key, name, size, type, storedLength }
    }),
    header: file,
  }
}
