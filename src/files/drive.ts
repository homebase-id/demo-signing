import { getPayloadBytes, queryBatch, uploadFile, type DotYouClient, type HomebaseFile, type TargetDrive } from '@homebase-id/js-lib/core'
import { signedFilesDrive } from '../appDefinition'
import type { SigningReader } from './readPayload'
import { envelopeKey, signingOf, type Signing, type SigningUpload } from './storedSigning'

const drive: TargetDrive = { alias: signedFilesDrive.alias, type: signedFilesDrive.type }
const pageLength = 100

export async function storeSigning(client: DotYouClient, { fileKey, metadata, payloads }: SigningUpload): Promise<void> {
  const stored = await uploadFile(client, { storageOptions: { drive } }, metadata, payloads, undefined, true, undefined, {
    aesKey: fileKey,
  })
  if (!stored) throw new Error('The identity gave no answer to the upload')
}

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

export const signingReader = (client: DotYouClient, fileId: string): SigningReader => ({
  envelope: () => read(client, fileId, envelopeKey),
  rangeOf: (key) => (start, end) => read(client, fileId, key, { chunkStart: start, chunkEnd: end }),
})
