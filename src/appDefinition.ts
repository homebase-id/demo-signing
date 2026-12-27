import type { TargetDriveAccessRequest } from '@homebase-id/js-lib/auth'
import { AppPermissionType } from '@homebase-id/js-lib/network'

const noDrives: TargetDriveAccessRequest[] = []

// The install request is the app's whole definition: the one permission, and no drive
export const appDefinition = {
  id: 'c8f1d2a4-6b3e-4f5a-9d7c-2e1f0a9b8c7d',
  name: 'Signing demo',
  slug: 'signing-demo', // immutable once registered
  permissionKeys: [AppPermissionType.SignDocuments],
  drives: noDrives,
}
