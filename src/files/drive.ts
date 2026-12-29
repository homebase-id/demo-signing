import {
  decryptJsonContent,
  deleteFile,
  getPayloadBytes,
  getZkDriveKey,
  openClientLockedKeyHeader,
  patchFile,
  PriorityOptions,
  queryBatch,
  ScheduleOptions,
  SendContents,
  TransferUploadStatus,
  uploadFile,
  type ClientLockKeys,
  type DotYouClient,
  type FileQueryParams,
  type HomebaseFile,
  type PayloadFile,
  type TargetDrive,
  type UploadFileMetadata,
} from '@homebase-id/js-lib/core'
import { appDefinition, contractsDrive } from '../appDefinition'
import { readSignedEnvelope, type SignedEnvelope } from '../envelope'
import { answerFileType, answerOf, answerUpload, signedBy, type Answer, type AnswerContent, type Reason } from './answerFile'
import { sizeInWords } from './chosenFiles'
import { contractChange, contractFileType, contractOf, contractOfAnswer, envelopeKey, storedEnvelope, type About, type Contract } from './contractFile'
import { documentsAmong, documentsFileType, type Documents } from './documentsFile'
import type { FileUpload } from './ownFile'
import type { ContractReader } from './readPayload'
import { ContractChanged, NoDriveKey, NotDone, NothingGiven, TooLarge } from './refusal'

export const drive: TargetDrive = { alias: contractsDrive.alias, type: contractsDrive.type }
const pageLength = 100

// Without the key js-lib refuses only some uploads: a list comes without content, and a read gives nothing
export async function driveKeys(): Promise<ClientLockKeys> {
  const keys = await getZkDriveKey(drive)
  // Without the second nothing opens that others sent, and that would pass for what is broken
  if (!keys?.driveKey || !keys.writeOnlyPrivateKey) throw new NoDriveKey('This browser holds no key of the drive that it can use')
  return keys
}

// Those a file is sent to, each with the public key of their own drive of this app, which the file's key is sealed to
export type SendTo = Record<string, string>

// Whom a file was for, and those of them the identity will not send it to
export interface SentTo {
  to: string[]
  notSentTo: string[]
  notKnown?: true // whether it will send it to the others: it did what was asked, and its answer was lost
}

// The identities' servers read the notification: it says who asks or answers, and nothing of the contract
const notifying = (contractId: string, unEncryptedMessage: string) => ({
  useAppNotification: true as const,
  appNotificationOptions: {
    appId: appDefinition.id,
    typeId: contractId,
    tagId: contractId,
    silent: false,
    unEncryptedMessage,
  },
})

const sending = (recipients: string[]) => ({
  recipients,
  schedule: ScheduleOptions.SendLater as const,
  priority: PriorityOptions.Medium,
  sendContents: SendContents.All,
})

// A new contract: its documents, and the contract itself
export interface ContractUpload {
  documents: FileUpload
  contract: FileUpload
}

/**
 * Stored in the identity, which then sends both. The documents go first, so that nobody is asked to sign what is not
 * there, and the notification goes with the contract. When the documents are not stored nothing goes out, and when the
 * contract is not they are deleted again. The answer to the second can be lost on its way back: a contract that is there
 * after all is out, and all that is not known is for whom it was queued. Who is not sent the documents is not asked to sign them either.
 */
export async function storeContract(client: DotYouClient, { documents, contract }: ContractUpload, sendTo: SendTo): Promise<SentTo> {
  const stored = await upload(client, documents, sendTo)
  const contractId = contract.metadata.appData.uniqueId!
  try {
    const asked = Object.fromEntries(Object.entries(sendTo).filter(([who]) => !stored.notSentTo.includes(who)))
    const { notSentTo } = await upload(client, contract, asked, notifying(contractId, `${client.getHostIdentity()} asks for your signature`))
    return { to: stored.to, notSentTo: stored.to.filter((who) => stored.notSentTo.includes(who) || notSentTo.includes(who)) }
  } catch (e) {
    const isOut = await isStoredOrGone(client, contractId, stored.fileId).catch((why) =>
      console.error('The documents of a contract that is not stored stay:', why),
    )
    if (!isOut) throw e
    console.error('The contract is stored, and the answer to that was lost:', e)
    return { to: stored.to, notSentTo: stored.notSentTo, ...(stored.to.length > 0 && { notKnown: true }) }
  }
}

// Whether the contract is stored. When it is not, its documents go too
async function isStoredOrGone(client: DotYouClient, contractId: string, documentsId: string): Promise<boolean> {
  if (await isStored(client, contractId)) return true
  await deleteForGood(client, documentsId)
  return false
}

const isStored = async (client: DotYouClient, uniqueId: string): Promise<boolean> => (await filesOf(client, { clientUniqueIdAtLeastOne: [uniqueId] })).length > 0

type Uploaded = SentTo & { fileId: string }

async function upload(client: DotYouClient, file: FileUpload, sendTo: SendTo, notification?: ReturnType<typeof notifying>): Promise<Uploaded> {
  await driveKeys()
  const { fileKey, metadata, payloads } = file
  const recipients = Object.keys(sendTo)
  const to = sending(recipients)
  const transitOptions = recipients.length ? (notification ? { ...to, ...notification } : to) : undefined
  const stored = await uploadFile(client, { storageOptions: { drive }, transitOptions }, metadata, payloads, undefined, true, undefined, {
    aesKey: fileKey,
    sealToRecipients: sendTo,
  })
  if (!stored) throw new Error('The identity gave no answer to the upload')
  return { fileId: stored.file.fileId, ...sentTo(recipients, stored) }
}

const sentTo = (to: string[], { recipientStatus }: { recipientStatus: Record<string, TransferUploadStatus> | null }): SentTo => ({
  to,
  notSentTo: to.filter((recipient) => recipientStatus?.[recipient] !== TransferUploadStatus.Enqueued),
})

// What changes of a contract that is out. An envelope is the same one with more signatures: who has signed goes by it
export type Change = Pick<About, 'reminded' | 'cancelled'> & { envelope?: SignedEnvelope }

/**
 * The contract with something of it changed, stored in place of the version that was read, and sent to the recipients:
 * somebody left out keeps their copy as it is until a change that names them. Its documents are not touched. A recipient
 * without a key in sendTo is not sent it: the identity says so in the file's history. Refuses when the contract is no
 * longer that version. An answer that is lost on its way back is not a change that was not made: what is there by then says.
 */
export async function changeContract(
  client: DotYouClient,
  contract: Contract,
  { envelope, ...about }: Change,
  { recipients, sendTo, notification }: { recipients: string[]; sendTo: SendTo; notification?: string },
): Promise<SentTo> {
  const { aesKey } = await keyOf(contract)
  const { metadata, payloads } = contractChange(contract, about, envelope && (await storedEnvelope(envelope, aesKey)))
  try {
    return sentTo(recipients, await patch(client, contract, metadata, payloads, { recipients, sendTo, ...(notification !== undefined && notifying(contract.uniqueId, notification)) }))
  } catch (e) {
    if (e instanceof ContractChanged || !(await isChangedTo(client, contract, metadata.appData.content!).catch(() => false))) throw e
    console.error('The contract is changed, and the answer to that was lost:', e)
    return { to: recipients, notSentTo: recipients.filter((who) => !(who in sendTo)), ...(recipients.length > 0 && { notKnown: true }) }
  }
}

const keyOf = async ({ header }: Pick<Contract, 'header'>) => openClientLockedKeyHeader(header.sharedSecretEncryptedKeyHeader!, await driveKeys())

// A change of a file, which keeps its key: a payload that does not come with it stays encrypted with that
async function patch(
  client: DotYouClient,
  file: Pick<Contract, 'fileId' | 'versionTag' | 'header'>,
  metadata: UploadFileMetadata,
  payloads: PayloadFile[] = [],
  { sendTo = {}, recipients = [], ...notification }: { sendTo?: SendTo; recipients?: string[] } & Partial<ReturnType<typeof notifying>> = {},
) {
  const { fileId, versionTag } = file
  const refused = () => {
    throw new ContractChanged(`The file ${fileId} is no longer the version ${versionTag}`)
  }
  const instructions = { file: { fileId, targetDrive: drive }, versionTag, locale: 'local' as const, recipients, ...notification }
  const changed = await patchFile(client, await keyOf(file), instructions, metadata, payloads, undefined, undefined, refused, { sealToRecipients: sendTo })
  if (!changed) throw new Error('The identity gave no answer to the change')
  return changed
}

/**
 * Makes a file the reader's own, with the metadata it has: whoever sent it can change or delete it only until somebody else has
 * written it. Refuses when it is no longer the version that was read.
 */
export const keep = async (client: DotYouClient, file: Parameters<typeof patch>[1], metadata: UploadFileMetadata): Promise<void> =>
  void (await patch(client, file, metadata))

// Whether what is stored now is no longer the version that was read, and holds this
async function isChangedTo(client: DotYouClient, { fileId, uniqueId, versionTag }: Contract, content: string): Promise<boolean> {
  const file = (await filesOf(client, { fileType: [contractFileType], clientUniqueIdAtLeastOne: [uniqueId] })).find((one) => one.fileId === fileId)
  if (!file || file.fileMetadata.versionTag === versionTag) return false
  return opened(await driveKeys(), file, (now) => now.fileMetadata.appData.content === content)
}

// The answers of the identity itself to a contract, as they are now
export async function readOwnAnswers(client: DotYouClient, contract: Pick<Contract, 'uniqueId'>): Promise<Answer[]> {
  const keys = await driveKeys()
  const files = await filesOf(client, { fileType: [answerFileType], groupId: [contract.uniqueId] })
  const own = files.filter((file) => file.fileMetadata.senderOdinId === client.getHostIdentity())
  return withWhatWasSigned(client, own, await Promise.all(own.map((file) => opened(keys, file, answerOf))))
}

// Of the reader's own answers. What anybody else says they signed is not read: only the signature in their answer counts.
// Fails when it cannot be read now: without it, what they signed would pass for what they did not
const withWhatWasSigned = (client: DotYouClient, files: HomebaseFile[], answers: Answer[]): Promise<Answer[]> =>
  Promise.all(
    answers.map(async (answer) => {
      if (answer.answer !== 'signed' || answer.from !== client.getHostIdentity()) return answer
      const { fileId } = answer
      const header = files.find((file) => file.fileId === fileId)!
      return { ...answer, signed: await readSignedEnvelope(await read(client, { fileId, header }, envelopeKey)) }
    }),
  )

// That a contract was rejected. It is kept whether it can be sent or not, and nobody is notified
export async function storeRejection(client: DotYouClient, contract: Contract, reason: Reason, sendTo: SendTo): Promise<void> {
  const { title, from: organizer, uniqueId } = contract
  const answer = await answerUpload(uniqueId, { answer: 'rejected', reason, title, organizer })
  await upload(client, answer, sendTo).catch((e) => whenStored(client, answer, e))
}

// The answer to an upload was lost, or it failed: which of the two is asked
async function whenStored(client: DotYouClient, answer: FileUpload, failed: unknown): Promise<void> {
  if (!(await isStored(client, answer.metadata.appData.uniqueId!).catch(() => false))) throw failed
  console.error('The answer is stored, and that it was, was lost:', failed)
}

// The contract and its documents, for good. The documents first: were it to stop there, the contract is found again
export async function deleteContract(client: DotYouClient, { fileId, uniqueId, from }: Contract): Promise<void> {
  const documents = await filesOf(client, { fileType: [documentsFileType], groupId: [uniqueId] })
  for (const file of documents) if (file.fileMetadata.senderOdinId === from) await deleteIfThere(client, file.fileId, { fileType: [documentsFileType], groupId: [uniqueId] })
  await deleteIfThere(client, fileId, { fileType: [contractFileType], clientUniqueIdAtLeastOne: [uniqueId] })
}

// Another tab may have been first
async function deleteIfThere(client: DotYouClient, fileId: string, among: Omit<FileQueryParams, 'targetDrive'>): Promise<void> {
  await deleteForGood(client, fileId).catch(async (e) => {
    if ((await filesOf(client, among)).some((file) => file.fileId === fileId)) throw e
  })
}

// The signer keeps the copy, which says what they answered: so none stays of an answer that is not sent. One that is there is
// sent, also when the identity's answer to it was lost
export async function storeAnswer(client: DotYouClient, contract: Contract, content: AnswerContent, publicKeyJwk: string): Promise<void> {
  const notification = notifying(contract.uniqueId, `${client.getHostIdentity()} answered your request for a signature`)
  const answer = await answerUpload(contract.uniqueId, content)
  const stored = await upload(client, answer, { [contract.from]: publicKeyJwk }, notification).catch((e) => whenStored(client, answer, e))
  if (!stored?.notSentTo.length) return
  await deleteForGood(client, stored.fileId)
  throw new NotDone(`${client.getHostIdentity()} would not send it to ${contract.from}.`)
}

export const deleteAnswer = (client: DotYouClient, { fileId }: Pick<Answer, 'fileId'>): Promise<void> => deleteForGood(client, fileId)

// Nothing of it stays
async function deleteForGood(client: DotYouClient, fileId: string): Promise<void> {
  const deleted = await deleteFile(client, drive, fileId, undefined, undefined, undefined, true)
  if (!deleted) throw new Error(`The file ${fileId} was not deleted`)
}

// Opened one by one: js-lib fails a whole page for one content that does not open
async function opened<Read>(keys: ClientLockKeys, file: HomebaseFile, read: (file: HomebaseFile) => Read): Promise<Read> {
  const keyHeader = await openClientLockedKeyHeader(file.sharedSecretEncryptedKeyHeader, keys)
  return read(withContent(file, await decryptJsonContent(file.fileMetadata, keyHeader)))
}

const withContent = (file: HomebaseFile, content: string): HomebaseFile => ({
  ...file,
  fileMetadata: { ...file.fileMetadata, appData: { ...file.fileMetadata.appData, content } },
})

// One whose content does not open is a contract still, that cannot be read, and is rejected. Not one whose key does not open:
// that can be the fault of this browser's keys, so it throws
async function contractIn(keys: ClientLockKeys, file: HomebaseFile): Promise<Contract> {
  const keyHeader = await openClientLockedKeyHeader(file.sharedSecretEncryptedKeyHeader, keys)
  return contractOf(withContent(file, await decryptJsonContent(file.fileMetadata, keyHeader).catch(() => '')))
}

export interface Listed {
  contracts: Contract[]
  answers: Answer[]
}

// The contracts and the answers in the drive, newest first
export async function readList(client: DotYouClient): Promise<Listed> {
  const keys = await driveKeys()
  const files = await filesOf(client, { fileType: [contractFileType, answerFileType] })
  // A file that is not what it says is left out: one such file is no reason to list none
  const ofType = async <Read>(fileType: number, read: (file: HomebaseFile) => Promise<Read>) => {
    const theirs = files.filter((file) => file.fileMetadata.appData.fileType === fileType)
    const all = await Promise.all(theirs.map((file) => read(file).catch((e) => void console.warn(e))))
    return all.filter((one) => one !== undefined)
  }
  const contracts = await ofType(contractFileType, (file) => contractIn(keys, file))
  const answers = await withWhatWasSigned(client, files, await ofType(answerFileType, (file) => opened(keys, file, answerOf)))
  // One the reader signed stays, by their own answer, when its organizer takes the file away
  for (const answer of answers)
    if (answer.signed && !contracts.some((contract) => signedBy(answer.from, contract, [answer])))
      contracts.push(contractOfAnswer(answer))
  return { contracts, answers }
}

// One of the contracts as it is now. None when it is there no more
export async function readContract(client: DotYouClient, { fileId, uniqueId }: Pick<Contract, 'fileId' | 'uniqueId'>): Promise<Contract | undefined> {
  const keys = await driveKeys()
  const files = await filesOf(client, { fileType: [contractFileType], clientUniqueIdAtLeastOne: [uniqueId] })
  const file = files.find((one) => one.fileId === fileId)
  return file && contractIn(keys, file)
}

// The documents of a contract. None while they are still on their way
export async function findDocuments(client: DotYouClient, contract: Contract): Promise<Documents | undefined> {
  await driveKeys()
  return documentsAmong(await filesOf(client, { fileType: [documentsFileType], groupId: [contract.uniqueId] }), contract)
}

// Newest first, as they are stored: not opened
async function filesOf(client: DotYouClient, which: Omit<FileQueryParams, 'targetDrive'>): Promise<HomebaseFile[]> {
  const files: HomebaseFile[] = []
  let cursorState: string | undefined
  let page: HomebaseFile[]
  do {
    const answer = await queryBatch(
      client,
      { targetDrive: drive, ...which },
      { maxRecords: pageLength, cursorState, includeMetadataHeader: true, sorting: 'createdDate', ordering: 'newestFirst' },
    )
    page = answer.searchResults
    cursorState = answer.cursorState
    files.push(...page)
  } while (page.length === pageLength)
  return files
}

// The header goes along: a payload's answer carries no key, and js-lib would ask for the header again for every range
// The browser keeps a payload for a year under its address, and a change gives the envelope new bytes: hence lastModified
const read = async (client: DotYouClient, { fileId, header }: Pick<Contract, 'fileId' | 'header'>, key: string, range?: { chunkStart: number; chunkEnd: number }) => {
  await driveKeys()
  const lastModified = header.fileMetadata.payloads?.find((payload) => payload.key === key)?.lastModified
  const answer = await getPayloadBytes(client, drive, fileId, key, { ...range, header, lastModified })
  if (!answer) throw new NothingGiven(`Nothing for the payload ${key} of the file ${fileId}`)
  return answer.bytes
}

// The largest envelope there is: twenty signatures, five documents and the longest texts take less than half of it
export const maxEnvelopeBytes = 100_000

export const contractReader = (client: DotYouClient, contract: Contract, documents?: Documents): ContractReader => ({
  envelope: async () => {
    const stored = contract.header.fileMetadata.payloads?.find((payload) => payload.key === envelopeKey)?.bytesWritten ?? 0
    if (stored > maxEnvelopeBytes) throw new TooLarge(`It is larger than any this app makes: ${sizeInWords(stored)}`)
    return read(client, contract, envelopeKey)
  },
  rangeOf: (key) => async (start, end) => {
    if (!documents) throw new NothingGiven(`The documents of the contract ${contract.fileId} have not come`)
    return read(client, documents, key, { chunkStart: start, chunkEnd: end })
  },
})
