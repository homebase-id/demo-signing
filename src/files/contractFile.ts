import { isSealedKeyHeader, type HomebaseFile, type PayloadFileHeader } from '@homebase-id/js-lib/core'
import { envelopeAsJson, type SignedEnvelope } from '../envelope'
import { isIdentity } from '../envelope/identity'
import { readTime, timeExample } from '../envelope/time'
import { inLines, oneLine } from '../people/name'
import type { Answer, Reason } from './answerFile'
import { maxFiles } from './chosenFiles'
import { payloadKeyOf } from './documentsFile'
import { encryptPayload, type EncryptedPayload } from './encryptPayload'
import { ownFile, payloadOf, saidIn, type FileUpload } from './ownFile'
import { TooLarge } from './refusal'

// One contract is one uploaded file, with the signed envelope as its one payload, and its documents are another
// (documentsFile.ts). Everybody on it has a copy, of the same unique id. This is the file that changes

export const contractFileType = 4101
export const envelopeKey = 'envelope'

// What the list shows of a contract, so that it need not read the envelope. It is encrypted but not signed: a contract
// that is opened goes by its envelope, but for what is here only: the message, and what the organizer did with it since
export interface About {
  title: string
  message: string
  deadline?: string // as the envelope has it
  signers: string[]
  signed: string[] // those of the signers whose signature is in the envelope
  withdrawn?: Record<string, string> // who took theirs back, by whom, and when each did last: also of one who signed again
  replaces?: { id: string; title: string } // the contract it was made in place of, by its unique id
  reminded?: string // when those who had not signed were last reminded
  cancelled?: { time: string; message: string }
}

export const maxTitle = 100
export const maxMessage = 1000 // the longest message, with a contract or with its cancelling
export const maxSigners = 20

// A document, as the content says it: key is that of its payload in the documents file
export interface StoredFile {
  key: string
  name: string
  size: number
  type: string
}

export interface Contract extends About {
  fileId: string
  uniqueId: string // the same in everybody's copy: what an answer names
  versionTag: string // of this copy as it was read: what a change of it names
  created: number
  from: string // the identity that sent it, as the reader's own identity says; the reader for one of their own
  files: StoredFile[]
  header: PayloadFileHeader // the file as the list gave it: it holds what opens the envelope
  unreadable?: { fails: Reason; why: string } // nothing is known of it but whom it is from; why is a sentence
  isLocked?: true // its key does not open in this browser: nothing is known of it but whom it is from, and nothing is wrong with it
  organizerDid?: 'removed' | 'changed' // after the reader signed it: what is known of it is what they signed
}

type NamedFile = { name: string; size: number; type: string }

const keyed = (files: NamedFile[]): StoredFile[] => files.map(({ name, size, type }, i) => ({ key: payloadKeyOf(i), name, size, type }))

const contentOf = ({ title, message, deadline, signers, signed, withdrawn, replaces, reminded, cancelled }: About, files: StoredFile[]): string =>
  JSON.stringify({
    title,
    message,
    deadline,
    signers,
    signed,
    withdrawn: withdrawn && signers.map((signer) => withdrawn[signer] ?? null), // by their place: the names twenty times more would not fit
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
export const contentFits = (about: Omit<About, 'signed' | 'withdrawn' | 'reminded' | 'cancelled'>, files: NamedFile[]): boolean => {
  const withdrawn = Object.fromEntries(about.signers.map((signer) => [signer, timeExample]))
  const atMost = { ...about, signed: about.signers, withdrawn, reminded: timeExample, cancelled: cancelledAtLength }
  return new TextEncoder().encode(contentOf(atMost, keyed(files))).length <= maxContentBytes
}

// What of a contract that came is more than this app lets anybody send, as the end of a sentence. The names of the files, the
// signers and the title have one limit together, that of the content
export function whyTooMuch({ title, message, deadline, signers, replaces, cancelled }: Omit<About, 'signed'>, files: NamedFile[]): string | undefined {
  if (signers.length > maxSigners) return `it names ${signers.length} signers, and a contract takes ${maxSigners} at most`
  if (files.length > maxFiles) return `it names ${files.length} documents, and a contract takes ${maxFiles} at most`
  if (title.length > maxTitle) return `its title is longer than ${maxTitle} characters`
  if (Math.max(message.length, cancelled?.message.length ?? 0) > maxMessage) return `its message is longer than ${maxMessage} characters`
  if (!contentFits({ title, message, deadline, signers, replaces }, files)) return 'the names in it are longer than a contract takes'
  return undefined
}

const contractMetadata = (uniqueId: string, about: About, files: StoredFile[]) =>
  ownFile({ fileType: contractFileType, uniqueId, content: contentOf(about, files) })

// What is stored of a signed envelope: the payload, and in the content who has signed it
export interface StoredEnvelope {
  signed: string[]
  payload: EncryptedPayload
}

export const storedEnvelope = async (envelope: SignedEnvelope, fileKey: Uint8Array): Promise<StoredEnvelope> => ({
  signed: envelope.Signatures.map((signature) => signature.Identity),
  payload: await encryptPayload(new Blob([envelopeAsJson(envelope)]), fileKey, 'application/json'),
})

export const contractUpload = (
  fileKey: Uint8Array,
  uniqueId: string,
  about: Omit<About, 'signed'>,
  files: NamedFile[],
  { signed, payload }: StoredEnvelope,
): FileUpload => ({
  fileKey,
  metadata: contractMetadata(uniqueId, { ...about, signed }, keyed(files)),
  payloads: [payloadOf(envelopeKey, payload)],
})

// The same contract with something of it changed, and with its new envelope when that is
export const contractChange = (contract: Contract, change: Partial<Omit<About, 'signed'>>, envelope?: StoredEnvelope) => {
  const signed = envelope?.signed ?? contract.signed
  return {
    metadata: { ...contractMetadata(contract.uniqueId, { ...contract, ...change, signed }, contract.files), versionTag: contract.versionTag },
    payloads: envelope ? [payloadOf(envelopeKey, envelope.payload)] : [],
  }
}

// Whether the reader's app has written the file: until then its key is as who sent it sealed it
export const isOwn = ({ header }: Pick<Contract, 'header'>): boolean => !isSealedKeyHeader(header.sharedSecretEncryptedKeyHeader)

const isText = (value: unknown): value is string => typeof value === 'string'
const isTime = (value: unknown): value is string => isText(value) && readTime(value) !== undefined
const isTexts = (value: unknown): value is string[] => Array.isArray(value) && value.every(isText)
const areIdentities = (value: unknown): value is string[] => isTexts(value) && value.every(isIdentity)

const isReplaced = (value: unknown): value is NonNullable<About['replaces']> => {
  const { id, title } = (value ?? {}) as Record<string, unknown>
  return isText(id) && isText(title)
}
const areTimes = (value: unknown): value is (string | null)[] => Array.isArray(value) && value.every((one) => one === null || isTime(one))
const isCancelled = (value: unknown): value is NonNullable<About['cancelled']> => {
  const { time, message } = (value ?? {}) as Record<string, unknown>
  return isTime(time) && isText(message)
}

export const unknownTitle = 'A contract that cannot be shown'
const nothingOfIt = { title: unknownTitle, message: '', signers: [], signed: [], files: [] }

// Throws for one that is no contract: whoever is connected may leave a file there
function knownOf(file: HomebaseFile) {
  const { senderOdinId: from, versionTag, created, appData } = file.fileMetadata
  if (!isText(from) || !from) throw new Error(`The file ${file.fileId} is no contract: it does not say who sent it`)
  if (!appData.uniqueId) throw new Error(`The file ${file.fileId} is no contract: it has no unique id`)
  return { fileId: file.fileId, uniqueId: appData.uniqueId, versionTag, created, from, header: file }
}

export function lockedContract(file: HomebaseFile): Contract {
  const known = knownOf(file)
  return { ...known, ...nothingOfIt, title: `A contract from ${known.from} that this browser can't open`, isLocked: true }
}

// A file of the app's drive as a query gives it, its content opened, if it could be
export function contractOf(file: HomebaseFile): Contract {
  const known = knownOf(file)
  try {
    return { ...known, ...contentIn(file) }
  } catch (e) {
    const why = `What came cannot be read as a contract: ${(e as Error).message}.`
    return { ...known, ...nothingOfIt, unreadable: { fails: e instanceof TooLarge ? 'too large' : 'broken', why } }
  }
}

function contentIn(file: HomebaseFile): About & { files: StoredFile[] } {
  const noContract = (why: string) => new Error(why)
  const { title, message, deadline, signers, signed, withdrawn, replaces, reminded, cancelled, files } = saidIn<keyof About | 'files'>(file, noContract)
  if (!isText(title) || !isText(message)) throw noContract('its content has no title or no message')
  if (deadline !== undefined && !isTime(deadline)) throw noContract('its deadline is not a time')
  if (!areIdentities(signers) || !isTexts(signed) || signers.length < 1) throw noContract('its content does not say who signs')
  if (withdrawn !== undefined && !areTimes(withdrawn)) throw noContract('it does not say who withdrew, and when')
  if (replaces !== undefined && !isReplaced(replaces)) throw noContract('it does not say which contract it replaces')
  if (reminded !== undefined && !isTime(reminded)) throw noContract('its reminder is not a time')
  if (cancelled !== undefined && !isCancelled(cancelled)) throw noContract('it does not say when it was cancelled, or with what message')
  if (!Array.isArray(files) || files.length < 1) throw noContract('its content lists no files')
  const listed = files.map((entry: Partial<StoredFile> | null) => {
    const { key, name, size, type } = entry ?? {}
    if (!isText(key) || !isText(name) || typeof size !== 'number' || !isText(type)) throw noContract('its content lists something that is not a file')
    return { key, name, size, type }
  })
  const tooMuch = whyTooMuch({ title, message, deadline, signers, replaces, cancelled }, listed)
  if (tooMuch) throw new TooLarge(tooMuch)
  if (!file.fileMetadata.payloads?.some((payload) => payload.key === envelopeKey)) throw noContract('it has no envelope')

  return {
    title: oneLine(title),
    message: inLines(message),
    deadline,
    signers,
    signed: [...new Set(signed)].filter((who) => signers.includes(who)),
    withdrawn: withdrawn && Object.fromEntries(signers.flatMap((signer, i) => (withdrawn[i] ? [[signer, withdrawn[i]]] : []))),
    replaces: replaces && { id: replaces.id, title: oneLine(replaces.title) },
    reminded,
    cancelled: cancelled && { time: cancelled.time, message: inLines(cancelled.message) },
    files: listed,
  }
}

// One that its organizer took away after the reader signed it, from their own answer: it stays among theirs
export function contractOfAnswer({ fileId, created, contractId, signed, message = '' }: Answer): Contract {
  const { Envelope: { AdditionalInfo: { title, organizer } = {}, Signers: signers = [] }, Signatures: signatures } = signed!
  return {
    fileId,
    uniqueId: contractId,
    versionTag: fileId,
    created,
    from: String(organizer),
    ...nothingOfIt,
    title: oneLine(String(title)),
    message,
    signers,
    signed: signatures.map((signature) => signature.Identity),
    header: { fileMetadata: {}, sharedSecretEncryptedKeyHeader: undefined },
    organizerDid: 'removed',
  }
}
