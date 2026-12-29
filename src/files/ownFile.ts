import { SecurityGroupType, type HomebaseFile, type PayloadFileWithManualEncryption, type UploadFileMetadata } from '@homebase-id/js-lib/core'
import type { EncryptedPayload } from './encryptPayload'

// What the files of the app have in common: a contract, its documents and an answer

// One file to upload
export interface FileUpload {
  fileKey: Uint8Array // made here and given to js-lib: every payload is already encrypted with it
  metadata: UploadFileMetadata
  payloads: PayloadFileWithManualEncryption[]
}

export const newKey = () => crypto.getRandomValues(new Uint8Array(16))

// It may be sent, only the owner of a copy reads it, and it is encrypted
export const ownFile = (appData: UploadFileMetadata['appData']): UploadFileMetadata => ({
  allowDistribution: true,
  isEncrypted: true,
  accessControlList: { requiredSecurityGroup: SecurityGroupType.Owner },
  appData,
})

export const payloadOf = (key: string, { encrypted, iv, hash }: EncryptedPayload): PayloadFileWithManualEncryption => ({
  key,
  payload: encrypted,
  skipEncryption: true,
  iv,
  hash,
})

// What the content of a file that was read says, member by member, to be looked at one by one: anybody may have written it
export function saidIn<Name extends string>(file: HomebaseFile, refused: (why: string) => Error): { [name in Name]?: unknown } {
  try {
    return JSON.parse(file.fileMetadata.appData.content) ?? {}
  } catch {
    throw refused('its content is not JSON')
  }
}
