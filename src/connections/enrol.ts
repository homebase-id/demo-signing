import { getEnrollmentCandidates, grantCircleToMany } from '@homebase-id/js-lib/network'
import { appDefinition } from '../appDefinition'
import { areConnectionsAdded, clientFor, noteConnectionsAdded } from '../auth/auth'

// Who connects after the install joins the app's circle by itself; those from before are added here, so that they can
// leave a file in the app's drive. Once after each sign-in and not at every page load: whoever the owner takes out of the
// circle stays out until then, as the identity keeps no memory of that. Nothing on the page waits for it, or fails with it
export async function enrolConnections(identity: string): Promise<void> {
  try {
    if (areConnectionsAdded()) return
    const client = clientFor(identity)
    for (const { circleId, candidates } of await getEnrollmentCandidates(client, appDefinition.id))
      await grantCircleToMany(
        client,
        circleId,
        candidates.map((candidate) => candidate.odinId),
      )
    clientFor(identity) // still the same sign-in
    noteConnectionsAdded()
  } catch (e) {
    console.error("[connections] not all connections were added to the app's circle", e)
  }
}
