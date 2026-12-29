import {
  decryptJsonContent,
  decryptKeyHeader,
  getPayloadBytes,
  getZkDriveKey,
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
import { appDefinition, signedFilesDrive } from '../appDefinition'
import { contractFileType, contractOf, envelopeKey, type Contract, type ContractUpload } from './contractFile'
import type { ContractReader } from './readPayload'
import { NoDriveKey, NothingGiven } from './refusal'

export const drive: TargetDrive = { alias: signedFilesDrive.alias, type: signedFilesDrive.type }
const pageLength = 100

// Without the key js-lib refuses only some uploads: a list comes without content, and a read gives nothing
export const assertDriveKey = async () => {
  if (!(await getZkDriveKey(drive))?.driveKey) throw new NoDriveKey('This browser holds no key of the drive that it can use')
}

// The other signers, each with the public key of their own drive of this app, which the contract's key is sealed to
export type SendTo = Record<string, string>

// The identities' servers read the notification: it says who asks, and nothing of the contract
const sending = (client: DotYouClient, recipients: string[], contractId: string): TransitOptions => ({
  recipients,
  schedule: ScheduleOptions.SendLater,
  priority: PriorityOptions.Medium,
  sendContents: SendContents.All,
  useAppNotification: true,
  appNotificationOptions: {
    appId: appDefinition.id,
    typeId: contractId,
    tagId: contractId,
    silent: false,
    unEncryptedMessage: `${client.getHostIdentity()} asks for your signature`,
  },
})

// Stored in the identity, which then sends it. Gives those it will not be sent to
export async function storeContract(client: DotYouClient, { fileKey, metadata, payloads }: ContractUpload, sendTo: SendTo): Promise<string[]> {
  await assertDriveKey()
  const recipients = Object.keys(sendTo)
  const transitOptions = recipients.length ? sending(client, recipients, metadata.appData.uniqueId!) : undefined
  const stored = await uploadFile(client, { storageOptions: { drive }, transitOptions }, metadata, payloads, undefined, true, undefined, {
    aesKey: fileKey,
    sealToRecipients: sendTo,
  })
  if (!stored) throw new Error('The identity gave no answer to the upload')
  return recipients.filter((recipient) => stored.recipientStatus[recipient] !== TransferUploadStatus.Enqueued)
}

// Opened one by one: js-lib fails a whole page for one content that does not open
async function opened(client: DotYouClient, file: HomebaseFile): Promise<Contract> {
  const keyHeader = await decryptKeyHeader(client, file.sharedSecretEncryptedKeyHeader, drive)
  const content = await decryptJsonContent(file.fileMetadata, keyHeader)
  return contractOf({ ...file, fileMetadata: { ...file.fileMetadata, appData: { ...file.fileMetadata.appData, content } } })
}

export async function listContracts(client: DotYouClient): Promise<Contract[]> {
  await assertDriveKey()
  const files: HomebaseFile[] = []
  let cursorState: string | undefined
  let page: HomebaseFile[]
  do {
    const answer = await queryBatch(
      client,
      { targetDrive: drive, fileType: [contractFileType] },
      { maxRecords: pageLength, cursorState, includeMetadataHeader: true, sorting: 'createdDate', ordering: 'newestFirst' },
    )
    page = answer.searchResults
    cursorState = answer.cursorState
    files.push(...page)
  } while (page.length === pageLength)

  // A file that does not open or is no contract is left out: one such file is no reason to list none
  const contracts = files.map((file) => opened(client, file).catch((e) => void console.warn(e)))
  return (await Promise.all(contracts)).filter((contract) => !!contract)
}

// The header goes along: a payload's answer carries no key, and js-lib would ask for the header again for every range
const read = async (client: DotYouClient, { fileId, header }: Contract, key: string, range?: { chunkStart: number; chunkEnd: number }) => {
  await assertDriveKey()
  const answer = await getPayloadBytes(client, drive, fileId, key, { ...range, header })
  if (!answer) throw new NothingGiven(`Nothing for the payload ${key} of the file ${fileId}`)
  return answer.bytes
}

export const contractReader = (client: DotYouClient, contract: Contract): ContractReader => ({
  envelope: () => read(client, contract, envelopeKey),
  rangeOf: (key) => (start, end) => read(client, contract, key, { chunkStart: start, chunkEnd: end }),
})
