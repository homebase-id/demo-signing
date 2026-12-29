import { getPublicSigningKey } from '@homebase-id/js-lib/auth'
import type { Signer } from '../envelope'
import { isSameKey, keyTextOfJwk } from '../envelope/es384'
import { NotDone } from '../files/refusal'

// Before a contract is signed. The app has its key from the sign-in, and nobody could confirm a signature with one that the
// identity does not publish any more
export async function checkOwnKey({ identity, publicKeyJwk }: Signer): Promise<void> {
  const published = await getPublicSigningKey(identity)
  if (published === undefined) throw new NotDone('Your identity publishes no signing key.')
  if (!isSameKey(keyTextOfJwk(published), keyTextOfJwk(publicKeyJwk))) throw new NotDone('Your identity has another signing key now. Sign out and in again.')
}
