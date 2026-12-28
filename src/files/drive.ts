import {
  getPayloadBytes,
  getZkDriveKey,
  queryBatch,
  uploadFile,
  type DotYouClient,
  type HomebaseFile,
  type TargetDrive,
} from '@homebase-id/js-lib/core'
import { signedFilesDrive } from '../appDefinition'
import type { SigningReader } from './readPayload'
import { NoDriveKey, NothingGiven } from './refusal'
import { envelopeKey, signingOf, type Signing, type SigningUpload } from './storedSigning'

const drive: TargetDrive = { alias: signedFilesDrive.alias, type: signedFilesDrive.type }
const pageLength = 100

// Asked first: without the key js-lib sends a file's key as for any other drive, lists files without their content
// and gives nothing for a payload
const assertDriveKey = async () => {
  if (!(await getZkDriveKey(drive))?.driveKey) throw new NoDriveKey('This browser holds no key of the drive that it can use')
}

export async function storeSigning(client: DotYouClient, { fileKey, metadata, payloads }: SigningUpload): Promise<void> {
  await assertDriveKey()
  const stored = await uploadFile(client, { storageOptions: { drive } }, metadata, payloads, undefined, true, undefined, {
    aesKey: fileKey,
  })
  if (!stored) throw new Error('The identity gave no answer to the upload')
}

export async function listSignings(client: DotYouClient): Promise<Signing[]> {
  await assertDriveKey()
  const files: HomebaseFile[] = []
  let cursorState: string | undefined
  let page: HomebaseFile[]
  do {
    const answer = await queryBatch(
      client,
      { targetDrive: drive },
      { maxRecords: pageLength, cursorState, includeMetadataHeader: true, sorting: 'createdDate', ordering: 'newestFirst' },
      { decrypt: true },
    )
    page = answer.searchResults
    cursorState = answer.cursorState
    files.push(...page)
  } while (page.length === pageLength)

  return files.map(signingOf)
}

// The header goes along: a payload's answer carries no key, and js-lib would ask for the header again for every range
const read = async (client: DotYouClient, { fileId, header }: Signing, key: string, range?: { chunkStart: number; chunkEnd: number }) => {
  await assertDriveKey()
  const answer = await getPayloadBytes(client, drive, fileId, key, { ...range, header })
  if (!answer) throw new NothingGiven(`Nothing for the payload ${key} of the file ${fileId}`)
  return answer.bytes
}

export const signingReader = (client: DotYouClient, signing: Signing): SigningReader => ({
  envelope: () => read(client, signing, envelopeKey),
  rangeOf: (key) => (start, end) => read(client, signing, key, { chunkStart: start, chunkEnd: end }),
})
