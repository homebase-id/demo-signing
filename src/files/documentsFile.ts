import type { HomebaseFile, PayloadFileHeader } from '@homebase-id/js-lib/core'
import type { Contract } from './contractFile'
import type { EncryptedPayload } from './encryptPayload'
import { ownFile, payloadOf, type FileUpload } from './ownFile'

// The documents of a contract are one file of their own, a payload for each. It is sent once and never changed: a change
// of the contract is sent whole to everybody, and would send them again. It says nothing itself: the envelope of the contract
// says what each is called and holds, in their order

export const documentsFileType = 4103
// file0001 to file0005: the identity takes a payload key of 8 to 10 characters
export const payloadKeyOf = (index: number) => `file${String(index + 1).padStart(4, '0')}`
// The identity stores a payload's descriptor readable, so no document's own type goes there
export const fileContentType = 'application/octet-stream'

export interface StoredDocument {
  key: string
  storedLength: number // of the encrypted bytes
}

// The documents of a contract that have come
export interface Documents {
  fileId: string
  uniqueId?: string
  versionTag: string // as it was read: what a change of it names
  stored: StoredDocument[]
  header: PayloadFileHeader // the file as a query gave it: it holds what opens a payload
}

export const documentsUpload = (fileKey: Uint8Array, contractId: string, documents: EncryptedPayload[]): FileUpload => ({
  fileKey,
  metadata: ownFile({ fileType: documentsFileType, groupId: contractId, uniqueId: crypto.randomUUID() }),
  payloads: documents.map((payload, i) => payloadOf(payloadKeyOf(i), payload)),
})

// Of the files that name the contract, newest first. Whoever is connected may leave one there, and everybody on the contract
// knows its id: only one that came from the identity the contract came from is its documents. They send it once, so the
// first of theirs is it
export function documentsAmong(files: HomebaseFile[], contract: Pick<Contract, 'from'>): Documents | undefined {
  const file = files.findLast(({ fileMetadata }) => fileMetadata.senderOdinId === contract.from)
  if (!file) return undefined

  const { versionTag, appData, payloads = [] } = file.fileMetadata
  return {
    fileId: file.fileId,
    uniqueId: appData?.uniqueId,
    versionTag,
    stored: payloads.map(({ key, bytesWritten = 0 }) => ({ key, storedLength: bytesWritten })),
    header: file,
  }
}

// The same file with nothing changed: the reader wrote it last then, and whoever sent it can change or delete it no more
export const documentsKept = (contractId: string, { uniqueId, versionTag }: Documents) => ({
  ...ownFile({ fileType: documentsFileType, groupId: contractId, uniqueId }),
  versionTag,
})
