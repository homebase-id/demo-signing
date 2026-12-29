import {
  decryptJsonContent,
  deleteFile,
  getPayloadBytes,
  getTransferHistory,
  getZkDriveKey,
  openClientLockedKeyHeader,
  patchFile,
  PriorityOptions,
  queryBatch,
  ScheduleOptions,
  SendContents,
  sendStoredFile,
  TransferStatus,
  TransferUploadStatus,
  uploadFile,
  type ClientLockKeys,
  type DotYouClient,
  type FileQueryParams,
  type HomebaseFile,
  type PayloadFile,
  type TargetDrive,
  type TransferHistory,
  type UploadFileMetadata,
} from '@homebase-id/js-lib/core'
import { stringGuidsEqual } from '@homebase-id/js-lib/helpers'
import { appDefinition, contractsDrive } from '../appDefinition'
import { envelopeAsJson, readSignedEnvelope, type SignedEnvelope } from '../envelope'
import { answerFileType, answerOf, answerUpload, signedAnswerOf, signedBy, type Answer, type AnswerContent, type Reason } from './answerFile'
import { sizeInWords } from './chosenFiles'
import { contractChange, contractFileType, contractOf, contractOfAnswer, envelopeKey, lockedContract, storedEnvelope, type About, type Contract } from './contractFile'
import { documentsAmong, documentsFileType, type Documents } from './documentsFile'
import { ownFile, type FileUpload } from './ownFile'
import type { ContractReader } from './readPayload'
import { noteSealed } from './sealedTo'
import { ContractChanged, NoDriveKey, NotDone, NothingGiven, NotKnown, statusOf, TooLarge } from './refusal'

export const drive: TargetDrive = { alias: contractsDrive.alias, type: contractsDrive.type }
const pageLength = 100

// Where the files of one contract are, by its unique id
const those = {
  contract: (id: string) => ({ fileType: [contractFileType], clientUniqueIdAtLeastOne: [id] }),
  documents: (id: string) => ({ fileType: [documentsFileType], groupId: [id] }),
  answer: (id: string) => ({ fileType: [answerFileType], groupId: [id] }),
}

// Without the key js-lib refuses only some uploads: a list comes without content, and a read gives nothing
export async function driveKeys(): Promise<ClientLockKeys> {
  const keys = await getZkDriveKey(drive)
  // Without the second nothing opens that others sent, and that would pass for what is broken
  if (!keys?.driveKey || !keys.writeOnlyPrivateKey) throw new NoDriveKey('This browser holds no key of the drive that it can use')
  return keys
}

// Those a file is sent to, each with the public key of their own drive of this app, which the file's key is sealed to
export type SendTo = Record<string, string>

// Whom a new file was for, and those of them the identity did not queue it for. What becomes of it then is in its history (arrivalsOf)
export interface SentTo {
  to: string[]
  notSentTo: string[]
  notKnown?: true // whether it queued it for the others: it did what was asked, and its answer was lost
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

export const asksToSign = (who: string) => `${who} asks for your signature`
export const stillWaits = (who: string) => `${who} still waits for your signature`
export const answered = (who: string) => `${who} answered your request for a signature`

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
 * contract is not they are deleted again; they stay while that is not known (isOut). Who is not sent the documents is not asked
 * to sign them either.
 */
export async function storeContract(client: DotYouClient, { documents, contract }: ContractUpload, sendTo: SendTo): Promise<SentTo> {
  const stored = await upload(client, documents, sendTo)
  const contractId = contract.metadata.appData.uniqueId!
  const asked = Object.fromEntries(Object.entries(sendTo).filter(([who]) => !stored.notSentTo.includes(who)))
  try {
    const sent = await uploadOrFind(client, contractId, 'sent', contract, asked, notifying(contractId, asksToSign(client.getHostIdentity())))
    const notSentTo = stored.to.filter((who) => stored.notSentTo.includes(who) || sent.notSentTo.includes(who))
    return { to: stored.to, notSentTo, ...(sent.notKnown && { notKnown: true }) }
  } catch (e) {
    if (!(e instanceof NotKnown))
      await deleteForGood(client, stored.fileId).catch((why) => console.error('The documents of a contract that is not stored stay:', why))
    throw e
  }
}

// Whether a contract of the identity's own is stored, of which that was not known. When it is not, its documents go too
export async function isOut(client: DotYouClient, uniqueId: string): Promise<boolean> {
  if (await storedAs(client, uniqueId)) return true
  await deleteDocuments(client, { uniqueId, from: client.getHostIdentity() })
  return false
}

const storedAs = async (client: DotYouClient, uniqueId: string): Promise<HomebaseFile | undefined> => (await filesOf(client, { clientUniqueIdAtLeastOne: [uniqueId] }))[0]

/**
 * The one way to find out whether something was done. A refusal says that it was not. When the answer was lost, or the server
 * failed, what is there by then says: that is what lookUp gives, and nothing when it was not done. When that can't be looked up
 * either it fails with NotKnown.
 */
async function orLookedUp<Done>(contractId: string, what: string, ask: () => Promise<Done>, lookUp: () => Promise<Done | false | undefined>): Promise<Done> {
  try {
    return await ask()
  } catch (failed) {
    if (failed instanceof ContractChanged || failed instanceof NoDriveKey || (statusOf(failed) ?? 500) < 500) throw failed
    const done = await lookUp().catch((why) => {
      console.error(`Whether it was ${what} is not known:`, failed, why)
      throw new NotKnown(contractId, what)
    })
    if (!done) throw failed
    console.error(`It was ${what}, and the answer to that was lost:`, failed)
    return done
  }
}

type Uploaded = SentTo & { fileId: string }

const uploadOrFind = (client: DotYouClient, contractId: string, what: string, file: FileUpload, sendTo: SendTo, notification?: ReturnType<typeof notifying>): Promise<Uploaded> =>
  orLookedUp(
    contractId,
    what,
    () => upload(client, file, sendTo, notification),
    async () => {
      const stored = await storedAs(client, file.metadata.appData.uniqueId!)
      const to = Object.keys(sendTo)
      return stored && { fileId: stored.fileId, to, notSentTo: [], ...(to.length > 0 && { notKnown: true }) }
    },
  )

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
  noteSealed(stored.file.fileId, stored.newVersionTag, sendTo)
  return { fileId: stored.file.fileId, ...sentTo(recipients, stored) }
}

const sentTo = (to: string[], { recipientStatus }: { recipientStatus: Record<string, TransferUploadStatus> | null }): SentTo => ({
  to,
  notSentTo: to.filter((recipient) => recipientStatus?.[recipient] !== TransferUploadStatus.Enqueued),
})

// What changes of a contract that is out. An envelope is the same one with other signatures
export type Change = Partial<Pick<About, 'reminded' | 'cancelled' | 'withdrawn'>> & { envelope?: SignedEnvelope }

/**
 * The contract with something of it changed, stored in place of the version that was read, and sent to the recipients:
 * somebody left out keeps their copy as it is until it is sent to them. Its documents are not touched. A recipient
 * without a key in sendTo is not sent it now: the identity says so in the file's history. Refuses when the contract is no
 * longer that version.
 */
export async function changeContract(
  client: DotYouClient,
  contract: Contract,
  { envelope, ...about }: Change,
  { recipients, sendTo, notification }: { recipients: string[]; sendTo: SendTo; notification?: string },
): Promise<void> {
  const { aesKey } = await keyOf(contract)
  const { metadata, payloads } = contractChange(contract, about, envelope && (await storedEnvelope(envelope, aesKey)))
  await orLookedUp(
    contract.uniqueId,
    about.cancelled ? 'cancelled' : envelope?.NotariusPublicus.length ? 'closed' : envelope ? 'signed' : 'sent',
    async () => !!(await patch(client, contract, metadata, payloads, { recipients, sendTo, ...(notification !== undefined && notifying(contract.uniqueId, notification)) })),
    () => isChangedTo(client, contract, metadata.appData.content!, envelope),
  )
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
    throw new ContractChanged('The contract was changed in the meantime.')
  }
  const instructions = { file: { fileId, targetDrive: drive }, versionTag, locale: 'local' as const, recipients, ...notification }
  const changed = await patchFile(client, await keyOf(file), instructions, metadata, payloads, undefined, undefined, refused, { sealToRecipients: sendTo })
  if (!changed) throw new Error('The identity gave no answer to the change')
  noteSealed(fileId, changed.newVersionTag, sendTo)
  return changed
}

/**
 * Makes a file the reader's own, with the metadata it has: whoever sent it can change or delete it only until somebody else has
 * written it. Refuses when it is no longer the version that was read.
 */
export const keep = async (client: DotYouClient, file: Parameters<typeof patch>[1], metadata: UploadFileMetadata): Promise<void> =>
  void (await patch(client, file, metadata))

// Whether what is stored now is no longer the version that was read, and holds this: closing changes nothing of the content
async function isChangedTo(client: DotYouClient, { fileId, uniqueId, versionTag }: Contract, content: string, envelope?: SignedEnvelope): Promise<boolean> {
  const file = (await filesOf(client, those.contract(uniqueId))).find((one) => one.fileId === fileId)
  if (!file || file.fileMetadata.versionTag === versionTag) return false
  if (!(await opened(await driveKeys(), file, (now) => now.fileMetadata.appData.content === content))) return false
  return !envelope || new TextDecoder().decode(await readEnvelope(client, { fileId, header: file })) === envelopeAsJson(envelope)
}

// The answers to a contract, as they are now. Of one that does not open here, whose it is
export async function readAnswers(client: DotYouClient, contract: Pick<Contract, 'uniqueId'>, notOpened: (from: string) => void = () => {}): Promise<Answer[]> {
  const keys = await driveKeys()
  return readable(await filesOf(client, those.answer(contract.uniqueId)), (file) =>
    answerIn(client, keys, file).catch((e) => {
      if (e instanceof DoesNotOpen) notOpened(file.fileMetadata.senderOdinId)
      throw e
    }),
  )
}

// Those of the identity itself
export const readOwnAnswers = async (client: DotYouClient, contract: Pick<Contract, 'uniqueId'>): Promise<Answer[]> =>
  (await readAnswers(client, contract)).filter((answer) => answer.from === client.getHostIdentity())

// With what was signed, of the reader's own. What anybody else says they signed is not read: only the signature in their answer
// counts. One of the reader's own that can't be read says that they signed all the same, or it would pass for what they did not
async function answerIn(client: DotYouClient, keys: ClientLockKeys, file: HomebaseFile): Promise<Answer> {
  const isTheirs = file.fileMetadata.senderOdinId === client.getHostIdentity()
  try {
    const answer = await opened(keys, file, answerOf)
    if (!isTheirs || answer.answer !== 'signed') return answer
    return { ...answer, signed: await readSignedEnvelope(await read(client, { fileId: file.fileId, header: file }, envelopeKey)) }
  } catch (e) {
    const signed = isTheirs && signedAnswerOf(file)
    if (!signed) throw e
    console.error('What the reader signed cannot be read now:', e)
    return signed
  }
}

// A file that is not what it says is left out: one such file is no reason to list none
async function readable<Read>(files: HomebaseFile[], read: (file: HomebaseFile) => Promise<Read>): Promise<Read[]> {
  const all = await Promise.all(files.map((file) => read(file).catch((e) => void console.warn(e))))
  return all.filter((one) => one !== undefined)
}

// The withdrawal that an answer holds
export const readWithdrawal = async (client: DotYouClient, { fileId, withdrawal }: Answer): Promise<SignedEnvelope> =>
  readSignedEnvelope(await readEnvelope(client, { fileId, header: withdrawal! }))

// That a contract was rejected. It is kept whether it can be sent or not, and nobody is notified
export async function storeRejection(client: DotYouClient, contract: Contract, reason: Reason, sendTo: SendTo): Promise<void> {
  const { title, from: organizer, uniqueId } = contract
  const answer = await answerUpload(uniqueId, { answer: 'rejected', reason, title, organizer })
  await uploadOrFind(client, uniqueId, 'rejected', answer, sendTo)
}

// The contract and its documents, for good. The documents first: were it to stop there, the contract is found again
export async function deleteContract(client: DotYouClient, contract: Contract): Promise<void> {
  await deleteDocuments(client, contract)
  await deleteIfThere(client, contract.fileId, those.contract(contract.uniqueId))
}

async function deleteDocuments(client: DotYouClient, { uniqueId, from }: Pick<Contract, 'uniqueId' | 'from'>): Promise<void> {
  const which = those.documents(uniqueId)
  for (const file of await filesOf(client, which)) if (file.fileMetadata.senderOdinId === from) await deleteIfThere(client, file.fileId, which)
}

// Another tab may have been first
async function deleteIfThere(client: DotYouClient, fileId: string, among: Omit<FileQueryParams, 'targetDrive'>): Promise<void> {
  await deleteForGood(client, fileId).catch(async (e) => {
    if ((await filesOf(client, among)).some((file) => file.fileId === fileId)) throw e
  })
}

// The signer keeps the copy, which says what they answered: so none stays of an answer that is not sent. The organizer's own, that they
// withdrew, goes to nobody, and there is no key for it
export async function storeAnswer(client: DotYouClient, contract: Contract, content: AnswerContent, publicKeyJwk?: string): Promise<void> {
  const notification = notifying(contract.uniqueId, answered(client.getHostIdentity()))
  const answer = await answerUpload(contract.uniqueId, content)
  const stored = await uploadOrFind(client, contract.uniqueId, content.answer, answer, publicKeyJwk ? { [contract.from]: publicKeyJwk } : {}, notification)
  if (!stored.notSentTo.length) return
  await deleteForGood(client, stored.fileId)
  throw new NotDone(`${client.getHostIdentity()} would not send it to ${contract.from}.`)
}

/**
 * Notes in the reader's own answer that the key of everybody was confirmed of the contract that is closed with this signature. Not in the contract, which its
 * organizer may have written. The answer is sent to nobody for it
 */
export async function noteConfirmed(client: DotYouClient, { fileId, contractId }: Answer, closure: string): Promise<void> {
  const header = (await filesOf(client, those.answer(contractId))).find((one) => one.fileId === fileId)
  if (!header) return
  const { versionTag, appData: { groupId, uniqueId } } = header.fileMetadata
  const content = JSON.stringify({ ...JSON.parse(await contentOf(await driveKeys(), header)), confirmed: closure })
  await patch(client, { fileId, versionTag, header }, { ...ownFile({ fileType: answerFileType, groupId, uniqueId, content }), versionTag })
}

export const deleteAnswer = (client: DotYouClient, { fileId }: Pick<Answer, 'fileId'>): Promise<void> => deleteForGood(client, fileId)

// Nothing of it stays
async function deleteForGood(client: DotYouClient, fileId: string): Promise<void> {
  const deleted = await deleteFile(client, drive, fileId, undefined, undefined, undefined, true)
  if (!deleted) throw new Error(`The file ${fileId} was not deleted`)
}

// Opened one by one: js-lib fails a whole page for one content that does not open
async function opened<Read>(keys: ClientLockKeys, file: HomebaseFile, read: (file: HomebaseFile) => Read): Promise<Read> {
  const content = await contentOf(keys, file).catch((e) => {
    throw new DoesNotOpen(`The file ${file.fileId} does not open: ${e}`)
  })
  return read(withContent(file, content))
}

class DoesNotOpen extends Error {}
const contentOf = async (keys: ClientLockKeys, { fileMetadata, sharedSecretEncryptedKeyHeader }: HomebaseFile): Promise<string> =>
  decryptJsonContent(fileMetadata, await openClientLockedKeyHeader(sharedSecretEncryptedKeyHeader, keys))

const withContent = (file: HomebaseFile, content: string): HomebaseFile => ({
  ...file,
  fileMetadata: { ...file.fileMetadata, appData: { ...file.fileMetadata.appData, content } },
})

// One whose content does not open is a contract still, that cannot be read, and is rejected. Not one whose key does not open:
// that can be the fault of this browser's keys
async function contractIn(keys: ClientLockKeys, file: HomebaseFile): Promise<Contract> {
  const keyHeader = await openClientLockedKeyHeader(file.sharedSecretEncryptedKeyHeader, keys).catch((e) => void console.error(`The key of the file ${file.fileId} does not open:`, e))
  if (!keyHeader) return lockedContract(file)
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
  const ofType = (fileType: number) => files.filter((file) => file.fileMetadata.appData.fileType === fileType)
  const contracts = await readable(ofType(contractFileType), (file) => contractIn(keys, file))
  const answers = await readable(ofType(answerFileType), (file) => answerIn(client, keys, file))
  // One the reader signed stays, by their own answer, when its organizer takes the file away: not when it is there and locked
  for (const answer of answers)
    if (answer.signed && !contracts.some((contract) => signedBy(answer.from, contract, [answer])))
      contracts.push(contractOfAnswer(answer))
  return { contracts, answers }
}

// One of the contracts as it is now. None when it is there no more; fails when it does not open
export async function readContract(client: DotYouClient, { fileId, uniqueId }: Pick<Contract, 'fileId' | 'uniqueId'>): Promise<Contract | undefined> {
  const keys = await driveKeys()
  const files = await filesOf(client, those.contract(uniqueId))
  const file = files.find((one) => one.fileId === fileId)
  const contract = file && (await contractIn(keys, file))
  if (contract?.isLocked) throw new NotDone("This browser can't open it. Sign out and in again.")
  return contract
}

// The documents of a contract. None while they are still on their way
export const findDocuments = async (client: DotYouClient, contract: Contract): Promise<Documents | undefined> => (await documentsOf(client, [contract]))[0]

// Those of several contracts in one reading, in their order
export async function documentsOf(client: DotYouClient, contracts: Pick<Contract, 'uniqueId' | 'from'>[]): Promise<(Documents | undefined)[]> {
  if (!contracts.length) return []
  await driveKeys()
  const files = await filesOf(client, { fileType: [documentsFileType], groupId: contracts.map((one) => one.uniqueId) })
  return contracts.map((contract) => documentsAmong(files.filter((file) => stringGuidsEqual(file.fileMetadata.appData.groupId, contract.uniqueId)), contract))
}

// What became of a file for one it was sent to
export interface Arrival {
  isOnItsWay: boolean // it waits in the outbox, or was not taken yet
  isDeleted: boolean // they deleted theirs, which stays so
  version: string | null // the last one of it that they took
}

// By whom it was sent to. None when the identity did not say
export async function arrivalsOf(client: DotYouClient, fileId: string): Promise<Map<string, Arrival> | undefined> {
  const answer = await getTransferHistory(client, drive, fileId)
  const arrival = ({ isInOutbox: isOnItsWay, latestTransferStatus, latestSuccessfullyDeliveredVersionTag: version }: TransferHistory['history']['results'][number]): Arrival => ({
    isOnItsWay,
    isDeleted: latestTransferStatus.toLowerCase() === TransferStatus.RecipientIdentityReturnedFileDeleted,
    version,
  })
  return answer ? new Map(answer.history.results.map((one) => [one.recipient, arrival(one)])) : undefined
}

// A file that this identity sent
export interface SentFile {
  is: keyof typeof those
  contractId: string
  fileId: string
  versionTag?: string // none for an answer: it has one version only
}

/**
 * Sends a stored file as it is now, to those of sendTo, with their keys. Gives those it is queued for; nobody when it is another version
 * by now, or gone. The caller has the turn.
 */
export async function sendAgain(client: DotYouClient, { is, contractId, fileId, versionTag }: SentFile, sendTo: SendTo, notification?: string): Promise<string[]> {
  await driveKeys()
  const file = (await filesOf(client, those[is](contractId))).find((one) => one.fileId === fileId)
  if (!file || (versionTag && file.fileMetadata.versionTag !== versionTag)) return []
  const { appNotificationOptions } = notification === undefined ? {} : notifying(contractId, notification)
  const recipients = Object.keys(sendTo)
  // Before it is known whether it goes out: that it can't be is no reason to try without end
  noteSealed(fileId, file.fileMetadata.versionTag, sendTo)
  const { notSentTo } = sentTo(recipients, await sendStoredFile(client, drive, file, recipients, { sealToRecipients: sendTo, appNotificationOptions }))
  return recipients.filter((who) => !notSentTo.includes(who))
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

// That of a contract, or of an answer
export async function readEnvelope(client: DotYouClient, file: Pick<Contract, 'fileId' | 'header'>): Promise<Uint8Array> {
  const stored = file.header.fileMetadata.payloads?.find((payload) => payload.key === envelopeKey)?.bytesWritten ?? 0
  if (stored > maxEnvelopeBytes) throw new TooLarge(`It is larger than any this app makes: ${sizeInWords(stored)}`)
  return read(client, file, envelopeKey)
}

export const contractReader = (client: DotYouClient, contract: Contract, documents?: Documents): ContractReader => ({
  envelope: () => readEnvelope(client, contract),
  rangeOf: (key) => async (start, end) => {
    if (!documents) throw new NothingGiven(`The documents of the contract ${contract.fileId} have not come`)
    return read(client, documents, key, { chunkStart: start, chunkEnd: end })
  },
})
