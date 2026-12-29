import {
  decryptJsonContent,
  decryptKeyHeader,
  deleteFile,
  getPayloadBytes,
  getZkDriveKey,
  patchFile,
  PriorityOptions,
  queryBatch,
  ScheduleOptions,
  SendContents,
  TransferUploadStatus,
  uploadFile,
  type DotYouClient,
  type FileQueryParams,
  type HomebaseFile,
  type TargetDrive,
  type TransitOptions,
} from '@homebase-id/js-lib/core'
import { appDefinition, contractsDrive } from '../appDefinition'
import type { SignedEnvelope } from '../envelope'
import { envelopeAsJson } from '../sign/signText'
import { answerFileType, answerMetadata, answerOf, type Answer, type AnswerContent } from './answerFile'
import {
  contractChange,
  contractFileType,
  contractOf,
  envelopeContentType,
  envelopeKey,
  type About,
  type Contract,
} from './contractFile'
import { documentsAmong, documentsFileType, type Documents } from './documentsFile'
import { encryptPayload } from './encryptPayload'
import type { FileUpload } from './ownFile'
import type { ContractReader } from './readPayload'
import { ContractChanged, NoDriveKey, NothingGiven, NotSent } from './refusal'

export const drive: TargetDrive = { alias: contractsDrive.alias, type: contractsDrive.type }
const pageLength = 100

// Without the key js-lib refuses only some uploads: a list comes without content, and a read gives nothing
export const assertDriveKey = async () => {
  if (!(await getZkDriveKey(drive))?.driveKey) throw new NoDriveKey('This browser holds no key of the drive that it can use')
}

// Those a file is sent to, each with the public key of their own drive of this app, which the file's key is sealed to
export type SendTo = Record<string, string>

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
 * contract is not they are deleted again. Gives those the contract is not sent to: who is not sent the documents is not
 * asked to sign them either.
 */
export async function storeContract(client: DotYouClient, { documents, contract }: ContractUpload, sendTo: SendTo): Promise<string[]> {
  const stored = await upload(client, documents, sendTo)
  const contractId = contract.metadata.appData.uniqueId!
  try {
    const asked = Object.fromEntries(Object.entries(sendTo).filter(([who]) => !stored.notSentTo.includes(who)))
    const { notSentTo } = await upload(client, contract, asked, notifying(contractId, `${client.getHostIdentity()} asks for your signature`))
    return Object.keys(sendTo).filter((who) => stored.notSentTo.includes(who) || notSentTo.includes(who))
  } catch (e) {
    await deleteUnlessStored(client, stored.fileId, contractId).catch((why) => console.error('The documents of a contract that is not stored stay:', why))
    throw e
  }
}

// The answer to an upload can be lost on its way back: a contract that is stored after all keeps its documents
async function deleteUnlessStored(client: DotYouClient, documentsId: string, contractId: string) {
  if (!(await filesOf(client, { clientUniqueIdAtLeastOne: [contractId] })).length) await deleteForGood(client, documentsId)
}

async function upload(client: DotYouClient, { fileKey, metadata, payloads }: FileUpload, sendTo: SendTo, notification?: ReturnType<typeof notifying>) {
  await assertDriveKey()
  const recipients = Object.keys(sendTo)
  const to = sending(recipients)
  const transitOptions = recipients.length ? (notification ? { ...to, ...notification } : to) : undefined
  const stored = await uploadFile(client, { storageOptions: { drive }, transitOptions }, metadata, payloads, undefined, true, undefined, {
    aesKey: fileKey,
    sealToRecipients: sendTo,
  })
  if (!stored) throw new Error('The identity gave no answer to the upload')
  return { fileId: stored.file.fileId, notSentTo: notQueued(recipients, stored) }
}

const notQueued = (recipients: string[], { recipientStatus }: { recipientStatus: Record<string, TransferUploadStatus> | null }) =>
  recipients.filter((recipient) => recipientStatus?.[recipient] !== TransferUploadStatus.Enqueued)

// What changes of a contract that is out. An envelope is the same one with more signatures: who has signed goes by it
export type Change = Pick<About, 'reminded' | 'cancelled'> & { envelope?: SignedEnvelope }

/**
 * The contract with something of it changed, stored in place of the version that was read, and sent to the recipients:
 * somebody left out keeps their copy as it is until a change that names them. Its documents are not touched. Gives those
 * it will not be sent to: a recipient without a key in sendTo is told so by the identity, in the file's history. Refuses
 * when the contract is no longer that version.
 */
export async function changeContract(
  client: DotYouClient,
  contract: Contract,
  { envelope: signed, ...about }: Change,
  { recipients, sendTo, notification }: { recipients: string[]; sendTo: SendTo; notification?: string },
): Promise<string[]> {
  await assertDriveKey()
  // The file keeps its key: an envelope that does not change stays encrypted with it
  const keyHeader = await decryptKeyHeader(client, contract.header.sharedSecretEncryptedKeyHeader!, drive)
  const { metadata, payloads } = signed
    ? contractChange(
        contract,
        { ...about, signed: signed.Signatures.map((signature) => signature.Identity) },
        await encryptPayload(new Blob([envelopeAsJson(signed)]), keyHeader.aesKey, envelopeContentType),
      )
    : contractChange(contract, about)

  const changed = await patchFile(
    client,
    keyHeader,
    {
      file: { fileId: contract.fileId, targetDrive: drive },
      versionTag: contract.versionTag,
      locale: 'local',
      recipients,
      ...(notification !== undefined && notifying(contract.uniqueId, notification)),
    },
    metadata,
    payloads,
    undefined,
    undefined,
    () => {
      throw new ContractChanged(`The contract ${contract.fileId} is no longer the version ${contract.versionTag}`)
    },
    { sealToRecipients: sendTo },
  )
  if (!changed) throw new Error('The identity gave no answer to the change')
  return notQueued(recipients, changed)
}

// The signer keeps the copy, which says what they answered: so none stays of an answer that is not sent
export async function storeAnswer(client: DotYouClient, contract: Contract, content: AnswerContent, publicKeyJwk: string): Promise<void> {
  await assertDriveKey()
  const recipients = [contract.from]
  const transitOptions: TransitOptions = {
    ...sending(recipients),
    ...notifying(contract.uniqueId, `${client.getHostIdentity()} answered your request for a signature`),
  }
  const metadata = answerMetadata(contract.uniqueId, content)
  const stored = await uploadFile(client, { storageOptions: { drive }, transitOptions }, metadata, [], undefined, true, undefined, {
    sealToRecipients: { [contract.from]: publicKeyJwk },
  })
  if (!stored) throw new Error('The identity gave no answer to the upload')
  if (!notQueued(recipients, stored).length) return
  await deleteAnswer(client, { fileId: stored.file.fileId })
  throw new NotSent(`${client.getHostIdentity()} would not send it to ${contract.from}.`)
}

export const deleteAnswer = (client: DotYouClient, { fileId }: Pick<Answer, 'fileId'>): Promise<void> => deleteForGood(client, fileId)

// Nothing of it stays
async function deleteForGood(client: DotYouClient, fileId: string): Promise<void> {
  const deleted = await deleteFile(client, drive, fileId, undefined, undefined, undefined, true)
  if (!deleted) throw new Error(`The file ${fileId} was not deleted`)
}

// Opened one by one: js-lib fails a whole page for one content that does not open
async function opened<Read extends object>(client: DotYouClient, file: HomebaseFile, read: (file: HomebaseFile) => Read): Promise<Read> {
  const keyHeader = await decryptKeyHeader(client, file.sharedSecretEncryptedKeyHeader, drive)
  const content = await decryptJsonContent(file.fileMetadata, keyHeader)
  return read({ ...file, fileMetadata: { ...file.fileMetadata, appData: { ...file.fileMetadata.appData, content } } })
}

export const listContracts = (client: DotYouClient): Promise<Contract[]> => listFiles(client, contractFileType, contractOf)
export const listAnswers = (client: DotYouClient): Promise<Answer[]> => listFiles(client, answerFileType, answerOf)

async function listFiles<Read extends object>(client: DotYouClient, fileType: number, read: (file: HomebaseFile) => Read): Promise<Read[]> {
  const files = await filesOf(client, { fileType: [fileType] })
  // A file that does not open or is not what it says is left out: one such file is no reason to list none
  const all = await Promise.all(files.map((file) => opened(client, file, read).catch((e) => void console.warn(e))))
  return all.filter((one): one is Awaited<Read> => !!one)
}

// The documents of a contract. None while they are still on their way
export const findDocuments = async (client: DotYouClient, contract: Contract): Promise<Documents | undefined> =>
  documentsAmong(await filesOf(client, { fileType: [documentsFileType], groupId: [contract.uniqueId] }), contract)

// Newest first, as they are stored: not opened
async function filesOf(client: DotYouClient, which: Omit<FileQueryParams, 'targetDrive'>): Promise<HomebaseFile[]> {
  await assertDriveKey()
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
  await assertDriveKey()
  const lastModified = header.fileMetadata.payloads?.find((payload) => payload.key === key)?.lastModified
  const answer = await getPayloadBytes(client, drive, fileId, key, { ...range, header, lastModified })
  if (!answer) throw new NothingGiven(`Nothing for the payload ${key} of the file ${fileId}`)
  return answer.bytes
}

export const contractReader = (client: DotYouClient, contract: Contract, documents?: Documents): ContractReader => ({
  envelope: () => read(client, contract, envelopeKey),
  rangeOf: (key) => async (start, end) => {
    if (!documents) throw new NothingGiven(`The documents of the contract ${contract.fileId} have not come`)
    return read(client, documents, key, { chunkStart: start, chunkEnd: end })
  },
})
