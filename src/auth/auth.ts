import {
  createEccPair,
  finalizeAuthentication,
  logout as logoutYouAuth,
  retrieveEccKey,
  saveEccKey,
  saveIdentity,
  throwAwayTheECCKey,
  YOUAUTH_AUTHORIZE_PATH,
} from '@homebase-id/js-lib/auth'
import { ApiType, clearZkKeys, DotYouClient, refreshZkDriveKeys, saveZkAppKey, setZkKeyStorage } from '@homebase-id/js-lib/core'
import { base64ToUint8Array, stringifyToQueryParams } from '@homebase-id/js-lib/helpers'
import { FINALIZE_PATH, identityOf, installRequest, isDomainName } from './installRequest'
import { readSignInAnswer } from './signInAnswer'

const APP_SHARED_SECRET = 'APSS'
const APP_AUTH_TOKEN = 'BX0900'
// Where js-lib keeps the name; read here, since js-lib's own read first writes a test value to storage
const IDENTITY = 'identity'
// Kept with a sign-in and gone with it: that the connections there were are in the app's circle (connections/enrol.ts)
const CONNECTIONS_ADDED = 'connections-added'
// So is what was sent and has not arrived yet (files/sealedTo.ts)
export const SEALED_TO = 'sealed-to'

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

// The app's zero-knowledge key and the locked keys of its drives are kept where the token is: in this browser
setZkKeyStorage({
  get: async (name) => kept(name),
  set: async (name, value) => localStorage.setItem(name, value),
  remove: async (name) => forget(name),
})

export const getIdentity = (): string | undefined => kept(IDENTITY) || undefined

// Credentials nobody is named for are no sign-in
export const hasCredentials = () => !!kept(APP_SHARED_SECRET) && !!getIdentity()

export const areConnectionsAdded = () => !!kept(CONNECTIONS_ADDED)
export const noteConnectionsAdded = () => localStorage.setItem(CONNECTIONS_ADDED, 'yes')

// Whether the sign-in kept here is this identity's: another tab may have signed out, or in as somebody else
export const isSignedInAs = (identity: string) => hasCredentials() && getIdentity() === identity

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

// The sign-in kept here is not that of the identity on the screen: another tab signed out, or in as somebody else
export class NotTheirSignIn extends Error {}

// What is asked in the name of the identity on the screen goes to that identity, with its token, or nowhere
export const clientFor = (identity: string): DotYouClient => {
  if (!isSignedInAs(identity)) throw new NotTheirSignIn(`The sign-in kept in this browser is not that of ${identity}`)
  return getDotYouClient()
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

// How long the identity gets for each answer that finishes a sign-in
const answerLimit = 15_000
const inTime = <Answer>(answer: Promise<Answer>) =>
  Promise.race([answer, new Promise<never>((_, fail) => setTimeout(() => fail(new Error('the identity did not answer in time')), answerLimit))])

// Finishes the sign-in the browser came back from, when one was started here and its answer is whole. Nothing that
// is kept is touched otherwise: what is given is a line for the person about what became of it
const finishSignIn = async (search: string): Promise<string | undefined> => {
  const answer = readSignInAnswer(search)
  // A pending key that cannot be read is no pending key
  const privateKey = await retrieveEccKey().catch(() => undefined)
  throwAwayTheECCKey()

  if (!privateKey)
    return answer.is !== 'cancelled' && !hasCredentials() ? 'This sign-in could not be finished here. Please sign in again.' : undefined
  if (answer.is === 'refused') {
    console.error(`[auth] the identity refused the sign-in (${answer.code}):`, answer.description)
    return `Your identity refused the sign-in (${answer.code}).`
  }
  if (answer.is === 'cancelled') return 'The sign-in was cancelled, or the answer was incomplete.'

  try {
    const { identity, publicKey, salt } = answer
    const { clientAuthToken, sharedSecret, zkAppKey } = await inTime(finalizeAuthentication(identity, privateKey, publicKey, salt))

    forget(CONNECTIONS_ADDED)
    saveIdentity(identity)
    localStorage.setItem(APP_SHARED_SECRET, sharedSecret)
    localStorage.setItem(APP_AUTH_TOKEN, clientAuthToken)
    // The keys kept from an earlier sign-in are not this sign-in's, also when its own are not fetched
    await clearZkKeys()
    if (zkAppKey) await saveZkAppKey(zkAppKey)
    // Without the keys of its drives the sign-in stands: the files part then says to sign out and in again
    await inTime(refreshZkDriveKeys(getDotYouClient())).catch((e) => console.error('[auth] the keys of the drives were not fetched', e))
  } catch (e) {
    console.error(e)
    return 'Could not finish signing in. Please try again.'
  }
}

// What the page shows: who is signed in, and a line for the person
export type Shown = { identity?: string; notice?: string }

// Read from storage once, when the page loads, and without asking the identity: a token it no longer takes shows
// when the list of contracts is read
export const startUp = async (path: string, search: string): Promise<Shown> => {
  try {
    // A sign-in left at the identity's page is over when any other page loads: its key is thrown away
    const notice = path === FINALIZE_PATH ? await finishSignIn(search) : undefined
    if (path !== FINALIZE_PATH) throwAwayTheECCKey()
    if (!hasCredentials()) return { notice }

    getDotYouClient() // throws on a kept value that cannot be read
    return { identity: getIdentity(), notice }
  } catch (e) {
    // Beside a sign-out and a refused token, the one more case in which a sign-in is forgotten: it cannot be read
    console.error(e)
    await forgetSignIn()
    return { notice: 'Could not read the sign-in kept in this browser. Please sign in again.' }
  }
}

// Signing out, and a token the identity refuses, act on the sign-in of the identity on the screen. When storage no
// longer holds it, nothing is forgotten, nobody is told and nothing is given: the page is out of date
export const forgetRefused = async (identity: string): Promise<Shown | undefined> => {
  if (!isSignedInAs(identity)) return undefined
  await forgetSignIn()
  return { notice: 'Your sign-in has ended. Sign in again to sign.' }
}

// Forgotten here first, then the identity is told and not waited for: a host that does not answer keeps nobody signed in
export const logout = async (identity: string): Promise<Shown | undefined> => {
  if (!isSignedInAs(identity)) return undefined
  const client = getDotYouClient()
  await forgetSignIn()
  logoutYouAuth(client).catch((e) => console.error('[auth] the identity was not told of the sign-out', e))
  return {}
}

// The token, the shared secret, that the connections were added, the app's key and the keys of its drives; the name stays for the sign-in form
const forgetSignIn = async () => {
  forget(APP_SHARED_SECRET)
  forget(APP_AUTH_TOKEN)
  forget(CONNECTIONS_ADDED)
  forget(SEALED_TO)
  await clearZkKeys()
}
