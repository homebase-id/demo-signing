import { isDomainName } from './installRequest'

// What the identity sends the browser back with after a sign-in, in the address's query
export type SignInAnswer =
  | { is: 'given'; identity: string; publicKey: string; salt: string }
  | { is: 'cancelled' } // by the person, or what came back is not whole
  | { is: 'refused'; code: string; description?: string }

// The code the owner console sends when the person says no; every other code is the identity's own refusal
const cancelledByUser = 'cancelled-by-user'

export function readSignInAnswer(search: string): SignInAnswer {
  const query = new URLSearchParams(search)

  const error = query.get('error')
  if (error === cancelledByUser) return { is: 'cancelled' }
  // The code is shown, and anyone can write an address: only what a code looks like is
  if (error !== null)
    return {
      is: 'refused',
      code: /^[a-z0-9-]{1,40}$/.test(error) ? error : 'unknown',
      description: query.get('error_description') ?? undefined,
    }

  const identity = query.get('identity')
  const publicKey = query.get('public_key')
  const salt = query.get('salt')
  // The identity becomes the host that is asked next: nothing but a domain name is one
  const whole = identity && publicKey && salt && isDomainName(identity)
  return whole ? { is: 'given', identity, publicKey, salt } : { is: 'cancelled' }
}
