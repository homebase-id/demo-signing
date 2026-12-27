// What the identity sends the browser back with after a sign-in, in the address's query
export interface SignInAnswer {
  identity: string
  publicKey: string
  salt: string
}

// Undefined when the sign-in was cancelled or the answer is incomplete
export function readSignInAnswer(search: string): SignInAnswer | undefined {
  const query = new URLSearchParams(search)
  const identity = query.get('identity')
  const publicKey = query.get('public_key')
  const salt = query.get('salt')

  return identity && publicKey && salt ? { identity, publicKey, salt } : undefined
}
