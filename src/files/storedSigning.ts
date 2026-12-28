import {
  SecurityGroupType,
  type HomebaseFile,
  type PayloadFileHeader,
  type PayloadFileWithManualEncryption,
  type UploadFileMetadata,
} from '@homebase-id/js-lib/core'
import type { EncryptedPayload } from './encryptPayload'

// One signing is one uploaded file: a payload for each file that was signed, and one for their signed envelope

export const envelopeKey = 'envelope'
// file0001 to file0005: the identity takes a payload key of 8 to 10 characters
export const payloadKeyOf = (index: number) => `file${String(index + 1).padStart(4, '0')}`

// The identity stores a payload's descriptor readable, so no file's own type goes there
export const fileContentType = 'application/octet-stream'
export const envelopeContentType = 'application/json'

// What is kept of each file. It goes in the uploaded file's content, which is encrypted
export interface StoredFile {
  key: string
  name: string
  size: number
  type: string
}

export interface SigningUpload {
  fileKey: Uint8Array // made here and given to js-lib: every payload is already encrypted with it
  metadata: UploadFileMetadata
  payloads: PayloadFileWithManualEncryption[]
}

export interface Signing {
  fileId: string
  created: number
  files: (StoredFile & { storedLength: number })[] // storedLength is that of the encrypted bytes
  header: PayloadFileHeader // the file as the list gave it: it holds what opens a payload
}

type FileOfSigning = { file: { name: string; size: number; type: string }; payload: EncryptedPayload }

export function signingUpload(fileKey: Uint8Array, files: FileOfSigning[], envelope: EncryptedPayload): SigningUpload {
  const stored: StoredFile[] = files.map(({ file }, i) => ({ key: payloadKeyOf(i), name: file.name, size: file.size, type: file.type }))
  const payloadOf = (key: string, { encrypted, iv, hash }: EncryptedPayload): PayloadFileWithManualEncryption => ({
    key,
    payload: encrypted,
    skipEncryption: true,
    iv,
    hash,
  })

  return {
    fileKey,
    metadata: {
      allowDistribution: false,
      isEncrypted: true,
      accessControlList: { requiredSecurityGroup: SecurityGroupType.Owner },
      appData: { content: JSON.stringify({ files: stored }) },
    },
    payloads: [...files.map(({ payload }, i) => payloadOf(payloadKeyOf(i), payload)), payloadOf(envelopeKey, envelope)],
  }
}

// A file of the app's drive as a query gives it, its content opened. Throws for one that is no signing
export function signingOf(file: HomebaseFile): Signing {
  const notASigning = (why: string) => new Error(`The file ${file.fileId} is not a signing: ${why}`)
  const storedLengthOf = (key: string) => file.fileMetadata.payloads?.find((payload) => payload.key === key)?.bytesWritten

  let content: unknown
  try {
    content = JSON.parse(file.fileMetadata.appData.content)
  } catch {
    throw notASigning('its content is not JSON')
  }
  const files = (content as { files?: unknown } | null)?.files
  if (!Array.isArray(files) || files.length < 1) throw notASigning('its content lists no files')
  if (storedLengthOf(envelopeKey) === undefined) throw notASigning('it has no envelope')

  return {
    fileId: file.fileId,
    created: file.fileMetadata.created,
    files: files.map((entry: Partial<StoredFile> | null) => {
      const { key, name, size, type } = entry ?? {}
      if (typeof key !== 'string' || typeof name !== 'string' || typeof size !== 'number' || typeof type !== 'string')
        throw notASigning('its content lists something that is not a file')
      const storedLength = storedLengthOf(key)
      if (storedLength === undefined) throw notASigning(`it has no payload ${key}`)
      return { key, name, size, type, storedLength }
    }),
    header: file,
  }
}
