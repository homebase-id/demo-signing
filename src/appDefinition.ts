import type { TargetDriveAccessRequest } from '@homebase-id/js-lib/auth'
import { DrivePermissionType } from '@homebase-id/js-lib/core'
import { AppPermissionType } from '@homebase-id/js-lib/network'

// The app's own drive, for the files it signs and their envelopes. Private: the identity's server cannot open them
export const signedFilesDrive: TargetDriveAccessRequest = {
  alias: '7221a4fde6ed4ca59a5a9ba3ae24de33',
  type: '2f058abdb8b24bde80ef5e21a521f2ed',
  name: 'Signed files',
  description: 'The files you signed with the Signing demo, each with its signed envelope',
  permissions: [DrivePermissionType.Read, DrivePermissionType.Write],
  driveSlug: 'signed-files', // immutable once the drive is made
  driveTypeSlug: 'signed-files',
  sharingModel: 'private',
  requirePayloadHashes: true,
}

// The install request is the app's whole definition: the one permission, and the one drive
export const appDefinition = {
  id: 'c8f1d2a4-6b3e-4f5a-9d7c-2e1f0a9b8c7d',
  name: 'Signing demo',
  slug: 'signing-demo', // immutable once registered
  permissionKeys: [AppPermissionType.SignDocuments],
  drives: [signedFilesDrive],
}
