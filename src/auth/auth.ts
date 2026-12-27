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
import type { SignInAnswer } from './signInAnswer'

const APP_SHARED_SECRET = 'APSS'
const APP_AUTH_TOKEN = 'BX0900'

// The app's zero-knowledge key is kept where the token and the shared secret are: in this browser, for this address
setZkKeyStorage({
  get: async (name) => localStorage.getItem(name),
  set: async (name, value) => localStorage.setItem(name, value),
  remove: async (name) => localStorage.removeItem(name),
})

export const getIdentity = (): string | undefined => retrieveIdentity() || undefined

export const getDotYouClient = (): DotYouClient => {
  const token = localStorage.getItem(APP_AUTH_TOKEN)
  const secret = localStorage.getItem(APP_SHARED_SECRET)
  return new DotYouClient({
    api: ApiType.App,
    hostIdentity: getIdentity() ?? '',
    sharedSecret: secret ? base64ToUint8Array(secret) : undefined,
    // js-lib sends it as the Bearer token
    headers: token ? { bx0900: token } : {},
  })
}

export const hasCredentials = () => !!localStorage.getItem(APP_SHARED_SECRET)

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

// Finishes the round trip with what the identity sent the browser back with
export const finalizeLogin = async ({ identity, publicKey, salt }: SignInAnswer) => {
  const privateKey = await retrieveEccKey()
  if (!privateKey) throw new Error('The sign-in key is missing; start the sign-in again.')

  const { clientAuthToken, sharedSecret, zkAppKey } = await finalizeAuthentication(identity, privateKey, publicKey, salt)

  saveIdentity(identity)
  localStorage.setItem(APP_SHARED_SECRET, sharedSecret)
  localStorage.setItem(APP_AUTH_TOKEN, clientAuthToken)
  // Without one, a key kept from an earlier sign-in is not this sign-in's
  if (zkAppKey) await saveZkAppKey(zkAppKey)
  else await clearZkKeys()
  throwAwayTheECCKey()
}

// The token, the shared secret, the app's key, and the key of a sign-in that did not finish
export const forgetSignIn = async () => {
  localStorage.removeItem(APP_SHARED_SECRET)
  localStorage.removeItem(APP_AUTH_TOKEN)
  throwAwayTheECCKey()
  await clearZkKeys()
}

// Forgotten here first, then the identity is told and not waited for: a host that does not answer keeps nobody signed in
export const logout = async () => {
  const client = getDotYouClient()
  await forgetSignIn()
  logoutYouAuth(client).catch((e) => console.error('[auth] the identity was not told of the sign-out', e))
}
