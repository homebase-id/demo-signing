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
import { FINALIZE_PATH, identityOf, installRequest, isDomainName } from './installRequest'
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

// Credentials nobody is named for are no sign-in
export const hasCredentials = () => !!kept(APP_SHARED_SECRET) && !!getIdentity()

// Whether the sign-in kept here is this identity's: another tab may have signed out, or in as somebody else
export const isSignedInAs = (identity: string) => hasCredentials() && getIdentity() === identity

// The sign-in kept here as one text: a page that shows another one is out of date
export const signInKept = () => [getIdentity(), kept(APP_AUTH_TOKEN), kept(APP_SHARED_SECRET)].join('\n')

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

// Sends the browser to the identity, which sends it back. Otherwise it stays, and this says why
export const login = async (typedIdentity: string): Promise<'not a domain name' | 'nothing kept' | undefined> => {
  const identity = identityOf(typedIdentity)
  if (!isDomainName(identity)) return 'not a domain name'

  // js-lib keeps nothing and says nothing when the browser lets this site store no data: the answer could never be used
  const eccKey = await createEccPair()
  await saveEccKey(eccKey)
  if (!(await retrieveEccKey())) return 'nothing kept'

  const params = await installRequest(eccKey.publicKey, window.location.origin, window.location.host)
  window.location.href = `https://${identity}${YOUAUTH_AUTHORIZE_PATH}?${stringifyToQueryParams(params)}`
}

// Finishes the sign-in the browser came back from, when one was started here and its answer is whole. Nothing that
// is kept is touched otherwise: the notice says what became of it
const finishSignIn = async (search: string): Promise<{ signedIn?: true; notice?: string }> => {
  const answer = readSignInAnswer(search)
  const privateKey = await retrieveEccKey()
  throwAwayTheECCKey()

  if (!privateKey) {
    const stray = answer.is !== 'cancelled' && !hasCredentials()
    return { notice: stray ? 'This sign-in could not be finished here. Please sign in again.' : undefined }
  }
  if (answer.is === 'refused') {
    console.error(`[auth] the identity refused the sign-in (${answer.code}):`, answer.description)
    return { notice: `Your identity refused the sign-in (${answer.code}).` }
  }
  if (answer.is === 'cancelled') return { notice: 'The sign-in was cancelled, or the answer was incomplete.' }

  try {
    const { identity, publicKey, salt } = answer
    const { clientAuthToken, sharedSecret, zkAppKey } = await finalizeAuthentication(identity, privateKey, publicKey, salt)

    saveIdentity(identity)
    localStorage.setItem(APP_SHARED_SECRET, sharedSecret)
    localStorage.setItem(APP_AUTH_TOKEN, clientAuthToken)
    // Without one, a key kept from an earlier sign-in is not this sign-in's
    if (zkAppKey) await saveZkAppKey(zkAppKey)
    else await clearZkKeys()
    return { signedIn: true }
  } catch (e) {
    console.error(e)
    return { notice: 'Could not finish signing in. Please try again.' }
  }
}

// What the page shows: who is signed in, and a line for the person
export type Shown = { identity?: string; notice?: string }

// Read from storage once, when the page loads
export const startUp = async (path: string, search: string): Promise<Shown> => {
  try {
    // A sign-in left at the identity's page is over when any other page loads: its key is thrown away
    const { signedIn, notice } = path === FINALIZE_PATH ? await finishSignIn(search) : {}
    if (path !== FINALIZE_PATH) throwAwayTheECCKey()

    const identity = getIdentity()
    if (!identity || !hasCredentials()) return { notice }
    // null: the identity could not be reached, and being offline is no reason to sign out
    if (signedIn || (await hasValidToken(getDotYouClient())) !== false) return { identity, notice }

    // Not forgotten: storage changed while the identity was asked, and what it says now is what the page shows
    return (await forgetRefused(identity)) ?? startUp('', '')
  } catch (e) {
    // Beside a sign-out and a refused token, the one more case in which a sign-in is forgotten: it cannot be read
    console.error(e)
    await forgetSignIn()
    return { notice: 'Could not read the sign-in kept in this browser. Please sign in again.' }
  }
}

// The identity refused the token of the sign-in a page shows. Forgotten only when storage still holds that sign-in;
// nothing is forgotten, and nothing given, when it holds another's or none: the page is out of date
export const forgetRefused = async (identity: string): Promise<Shown | undefined> => {
  if (!isSignedInAs(identity)) return undefined
  await forgetSignIn()
  return { notice: 'Your sign-in has ended. Sign in again to sign.' }
}

// The token, the shared secret and the app's key; the name stays for the sign-in form
const forgetSignIn = async () => {
  forget(APP_SHARED_SECRET)
  forget(APP_AUTH_TOKEN)
  await clearZkKeys()
}

// Forgotten here first, then the identity is told and not waited for: a host that does not answer keeps nobody signed in
export const logout = async () => {
  const client = getDotYouClient()
  await forgetSignIn()
  logoutYouAuth(client).catch((e) => console.error('[auth] the identity was not told of the sign-out', e))
}
