import { getEnrollmentCandidates, grantCircleToMany } from '@homebase-id/js-lib/network'
import { appDefinition } from '../appDefinition'
import { clientFor } from '../auth/auth'

// Who connects after the install joins the app's circle by itself; those from before are added here, so that they can
// leave a file in the app's drive. Nothing on the page waits for it, or fails with it
export async function enrolConnections(identity: string): Promise<void> {
  try {
    const client = clientFor(identity)
    for (const { circleId, candidates } of await getEnrollmentCandidates(client, appDefinition.id))
      await grantCircleToMany(
        client,
        circleId,
        candidates.map((candidate) => candidate.odinId),
      )
  } catch (e) {
    console.error("[connections] not all connections were added to the app's circle", e)
  }
}
