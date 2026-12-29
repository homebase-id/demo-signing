import { SecurityGroupType, type PayloadFileWithManualEncryption, type UploadFileMetadata } from '@homebase-id/js-lib/core'
import type { EncryptedPayload } from './encryptPayload'

// What the files of the app have in common: a contract, its documents and an answer

// One file to upload
export interface FileUpload {
  fileKey: Uint8Array // made here and given to js-lib: every payload is already encrypted with it
  metadata: UploadFileMetadata
  payloads: PayloadFileWithManualEncryption[]
}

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
