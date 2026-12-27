import {
  createEccPair,
  finalizeAuthentication,
  hasValidToken,
  logout as logoutYouAuth,
  retrieveEccKey,
  retrieveIdentity,
  saveEccKey,
  saveIdentity,
  throwAwayTheECCKey,
  YOUAUTH_AUTHORIZE_PATH,
} from '@homebase-id/js-lib/auth'
import { ApiType, clearZkKeys, DotYouClient, saveZkAppKey, setZkKeyStorage } from '@homebase-id/js-lib/core'
import { base64ToUint8Array, stringifyToQueryParams } from '@homebase-id/js-lib/helpers'
import { identityOf, installRequest, isDomainName } from './installRequest'
import { readSignInAnswer } from './signInAnswer'

const APP_SHARED_SECRET = 'APSS'
const APP_AUTH_TOKEN = 'BX0900'

// With site storage blocked every use of localStorage throws: nothing is kept then, and the page works signed out
const kept = (name: string): string | null => {
  try {
    return localStorage.getItem(name)
  } catch {
    return null
  }
}
const forget = (name: string) => {
  try {
    localStorage.removeItem(name)
  } catch {
    // nothing was kept
  }
}

// The app's zero-knowledge key is kept where the token and the shared secret are: in this browser, for this address
setZkKeyStorage({
  get: async (name) => kept(name),
  set: async (name, value) => localStorage.setItem(name, value),
  remove: async (name) => forget(name),
})

export const getIdentity = (): string | undefined => retrieveIdentity() || undefined

export const getDotYouClient = (): DotYouClient => {
  const token = kept(APP_AUTH_TOKEN)
  const secret = kept(APP_SHARED_SECRET)
  return new DotYouClient({
    api: ApiType.App,
    hostIdentity: getIdentity() ?? '',
    sharedSecret: secret ? base64ToUint8Array(secret) : undefined,
    // js-lib sends it as the Bearer token
    headers: token ? { bx0900: token } : {},
  })
}

export const hasCredentials = () => !!kept(APP_SHARED_SECRET)

// Whether the sign-in kept here is this identity's: another tab may have signed in as somebody else since
export const isSignedInAs = (identity: string) => hasCredentials() && getIdentity() === identity

// true or false, or null when the identity could not be reached
export const verifyToken = (): Promise<boolean | null> => hasValidToken(getDotYouClient())

// Sends the browser to the identity, which sends it back; false, and it stays, when what was typed is no domain name
export const login = async (typedIdentity: string): Promise<boolean> => {
  const identity = identityOf(typedIdentity)
  if (!isDomainName(identity)) return false

  const eccKey = await createEccPair()
  await saveEccKey(eccKey)

  const params = await installRequest(eccKey.publicKey, window.location.origin, window.location.host)
  window.location.href = `https://${identity}${YOUAUTH_AUTHORIZE_PATH}?${stringifyToQueryParams(params)}`
  return true
}

// What became of the sign-in the browser came back from
export type SignInEnd = { is: 'signed in' } | { is: 'none pending' } | { is: 'failed'; notice: string }

// Finishes the round trip with what the identity sent the browser back with, in the address's query
export const finishSignIn = async (search: string): Promise<SignInEnd> => {
  // No sign-in was started in this browser, so the address is no answer to one: what is kept here stays
  const privateKey = await retrieveEccKey()
  if (!privateKey) return { is: 'none pending' }

  const answer = readSignInAnswer(search)
  let notice = 'The sign-in was cancelled, or the answer was incomplete.'
  if (answer.is === 'refused') {
    console.error(`[auth] the identity refused the sign-in (${answer.code}):`, answer.description)
    notice = `Your identity refused the sign-in (${answer.code}).`
  }
  if (answer.is === 'given') {
    try {
      const { clientAuthToken, sharedSecret, zkAppKey } = await finalizeAuthentication(
        answer.identity,
        privateKey,
        answer.publicKey,
        answer.salt,
      )

      saveIdentity(answer.identity)
      localStorage.setItem(APP_SHARED_SECRET, sharedSecret)
      localStorage.setItem(APP_AUTH_TOKEN, clientAuthToken)
      // Without one, a key kept from an earlier sign-in is not this sign-in's
      if (zkAppKey) await saveZkAppKey(zkAppKey)
      else await clearZkKeys()
      throwAwayTheECCKey()
      return { is: 'signed in' }
    } catch (e) {
      console.error(e)
      notice = 'Could not finish signing in. Please try again.'
    }
  }

  // Also a sign-in kept from before: the person asked for a new one and did not get it
  await forgetSignIn()
  return { is: 'failed', notice }
}

// A sign-in that was started and left at the identity's page: its key is of no use any more
export const abandonSignIn = () => throwAwayTheECCKey()

// The token, the shared secret, the app's key, and the key of a sign-in that did not finish
export const forgetSignIn = async () => {
  forget(APP_SHARED_SECRET)
  forget(APP_AUTH_TOKEN)
  throwAwayTheECCKey()
  await clearZkKeys()
}

// Forgotten here first, then the identity is told and not waited for: a host that does not answer keeps nobody signed in
export const logout = async () => {
  const client = getDotYouClient()
  await forgetSignIn()
  logoutYouAuth(client).catch((e) => console.error('[auth] the identity was not told of the sign-out', e))
}
