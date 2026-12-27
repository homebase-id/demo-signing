import { getPayloadBytes, queryBatch, uploadFile, type DotYouClient, type HomebaseFile, type TargetDrive } from '@homebase-id/js-lib/core'
import { signedFilesDrive } from '../appDefinition'
import type { ReadRange } from './readPayload'
import { envelopeKey, signingOf, type Signing, type SigningUpload } from './storedSigning'

// What the app asks of its drive in the identity. Everything worked out is worked out elsewhere

const drive: TargetDrive = { alias: signedFilesDrive.alias, type: signedFilesDrive.type }
const pageLength = 100

export async function storeSigning(client: DotYouClient, { fileKey, metadata, payloads }: SigningUpload): Promise<void> {
  const stored = await uploadFile(client, { storageOptions: { drive } }, metadata, payloads, undefined, true, undefined, {
    aesKey: fileKey,
  })
  if (!stored) throw new Error('The identity gave no answer to the upload')
}

// Newest first
export async function listSignings(client: DotYouClient): Promise<Signing[]> {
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

// js-lib gives nothing for a read that failed, whatever the reason, and writes the reason to the console
const read = async (client: DotYouClient, fileId: string, key: string, range?: { chunkStart: number; chunkEnd: number }) => {
  const answer = await getPayloadBytes(client, drive, fileId, key, range)
  if (!answer) throw new Error(`Could not read the payload ${key} of the file ${fileId}`)
  return answer.bytes
}

export const rangeReader =
  (client: DotYouClient, fileId: string, key: string): ReadRange =>
  (start, end) =>
    read(client, fileId, key, { chunkStart: start, chunkEnd: end })

// Small, so read whole
export const readEnvelope = (client: DotYouClient, fileId: string) => read(client, fileId, envelopeKey)
