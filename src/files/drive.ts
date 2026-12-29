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
  type ContractUpload,
} from './contractFile'
import { encryptPayload } from './encryptPayload'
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

const sending = (recipients: string[], contractId: string, unEncryptedMessage: string): TransitOptions => ({
  recipients,
  schedule: ScheduleOptions.SendLater,
  priority: PriorityOptions.Medium,
  sendContents: SendContents.All,
  ...notifying(contractId, unEncryptedMessage),
})

// Stored in the identity, which then sends it. Gives those it will not be sent to
export async function storeContract(client: DotYouClient, { fileKey, metadata, payloads }: ContractUpload, sendTo: SendTo): Promise<string[]> {
  await assertDriveKey()
  const recipients = Object.keys(sendTo)
  const asks = `${client.getHostIdentity()} asks for your signature`
  const transitOptions = recipients.length ? sending(recipients, metadata.appData.uniqueId!, asks) : undefined
  const stored = await uploadFile(client, { storageOptions: { drive }, transitOptions }, metadata, payloads, undefined, true, undefined, {
    aesKey: fileKey,
    sealToRecipients: sendTo,
  })
  if (!stored) throw new Error('The identity gave no answer to the upload')
  return notQueued(recipients, stored)
}

const notQueued = (recipients: string[], { recipientStatus }: { recipientStatus: Record<string, TransferUploadStatus> | null }) =>
  recipients.filter((recipient) => recipientStatus?.[recipient] !== TransferUploadStatus.Enqueued)

// What changes of a contract that is out. An envelope is the same one with more signatures: who has signed goes by it
export type Change = Pick<About, 'reminded' | 'cancelled'> & { envelope?: SignedEnvelope }

/**
 * The contract with something of it changed, stored in place of the version that was read, and sent to the recipients:
 * somebody left out keeps their copy as it is until a change that names them. Its files are not sent again. Gives those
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
  // The file keeps its key: its other payloads are encrypted with it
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
  const transitOptions = sending(recipients, contract.uniqueId, `${client.getHostIdentity()} answered your request for a signature`)
  const metadata = answerMetadata(contract.uniqueId, content)
  const stored = await uploadFile(client, { storageOptions: { drive }, transitOptions }, metadata, [], undefined, true, undefined, {
    sealToRecipients: { [contract.from]: publicKeyJwk },
  })
  if (!stored) throw new Error('The identity gave no answer to the upload')
  if (!notQueued(recipients, stored).length) return
  await deleteAnswer(client, { fileId: stored.file.fileId })
  throw new NotSent(`${client.getHostIdentity()} would not send it to ${contract.from}.`)
}

// For good: nothing of it stays
export async function deleteAnswer(client: DotYouClient, { fileId }: Pick<Answer, 'fileId'>): Promise<void> {
  const deleted = await deleteFile(client, drive, fileId, undefined, undefined, undefined, true)
  if (!deleted) throw new Error(`The answer ${fileId} was not deleted`)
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
  await assertDriveKey()
  const files: HomebaseFile[] = []
  let cursorState: string | undefined
  let page: HomebaseFile[]
  do {
    const answer = await queryBatch(
      client,
      { targetDrive: drive, fileType: [fileType] },
      { maxRecords: pageLength, cursorState, includeMetadataHeader: true, sorting: 'createdDate', ordering: 'newestFirst' },
    )
    page = answer.searchResults
    cursorState = answer.cursorState
    files.push(...page)
  } while (page.length === pageLength)

  // A file that does not open or is not what it says is left out: one such file is no reason to list none
  const all = await Promise.all(files.map((file) => opened(client, file, read).catch((e) => void console.warn(e))))
  return all.filter((one): one is Awaited<Read> => !!one)
}

// The header goes along: a payload's answer carries no key, and js-lib would ask for the header again for every range
// The browser keeps a payload for a year under its address, and a change gives the envelope new bytes: hence lastModified
const read = async (client: DotYouClient, { fileId, header }: Contract, key: string, range?: { chunkStart: number; chunkEnd: number }) => {
  await assertDriveKey()
  const lastModified = header.fileMetadata.payloads?.find((payload) => payload.key === key)?.lastModified
  const answer = await getPayloadBytes(client, drive, fileId, key, { ...range, header, lastModified })
  if (!answer) throw new NothingGiven(`Nothing for the payload ${key} of the file ${fileId}`)
  return answer.bytes
}

export const contractReader = (client: DotYouClient, contract: Contract): ContractReader => ({
  envelope: () => read(client, contract, envelopeKey),
  rangeOf: (key) => (start, end) => read(client, contract, key, { chunkStart: start, chunkEnd: end }),
})
