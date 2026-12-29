import type { AppCircleRequest, TargetDriveAccessRequest } from '@homebase-id/js-lib/auth'
import { DrivePermissionType } from '@homebase-id/js-lib/core'
import { AppPermissionType, CircleGrantOn } from '@homebase-id/js-lib/network'

// The app's own drive, for the contracts and the answers to them. Private: the identity's server cannot open them
export const contractsDrive: TargetDriveAccessRequest = {
  alias: '7221a4fde6ed4ca59a5a9ba3ae24de33',
  type: '2f058abdb8b24bde80ef5e21a521f2ed',
  name: 'Contracts',
  description: 'The contracts of the Signing demo: those you send, and those you are asked to sign',
  permissions: [DrivePermissionType.Read, DrivePermissionType.Write],
  driveSlug: 'contracts', // immutable once the drive is made
  driveTypeSlug: 'contracts',
  sharingModel: 'private',
  requirePayloadHashes: true,
}

// Every connection joins it when it connects, and may then leave a file in the app's drive, and nothing else.
// Connections from before the install are the app's to add: src/connections/enrol.ts
export const signingCircle: AppCircleRequest = {
  slug: 'signing',
  name: 'Signing demo',
  description: 'Your connections. They can send you a contract to sign',
  driveGrants: [{ alias: contractsDrive.alias, type: contractsDrive.type, permissions: [DrivePermissionType.Write] }],
  grantOn: CircleGrantOn.Connect,
}

// The install request is the app's whole definition: its permissions, its drive and its circle
export const appDefinition = {
  id: 'c8f1d2a4-6b3e-4f5a-9d7c-2e1f0a9b8c7d',
  name: 'Signing demo',
  slug: 'signing-demo', // immutable once registered
  permissionKeys: [
    AppPermissionType.SignDocuments,
    AppPermissionType.ReadConnections,
    AppPermissionType.SendDataToOtherIdentitiesOnMyBehalf,
  ],
  drives: [contractsDrive],
  circles: [signingCircle],
}
