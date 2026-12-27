import { createEccPair, saveEccKey } from '@homebase-id/js-lib/auth'
import { saveZkAppKey } from '@homebase-id/js-lib/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// What the identity is told and what it answers: no test here reaches one
const { toldTheIdentity, tokenExchange } = vi.hoisted(() => ({ toldTheIdentity: vi.fn(), tokenExchange: vi.fn() }))
vi.mock('@homebase-id/js-lib/auth', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@homebase-id/js-lib/auth')>()),
  logout: toldTheIdentity,
  finalizeAuthentication: tokenExchange,
}))

// The browser's storage, which a browser may refuse a site altogether
const kept = new Map<string, string>()
const written: string[] = []
let blocked = false
const unlessBlocked = <Result>(touch: () => Result) => {
  if (blocked) throw new DOMException('The operation is insecure.', 'SecurityError')
  return touch()
}
vi.stubGlobal('localStorage', {
  getItem: (name: string) => unlessBlocked(() => kept.get(name) ?? null),
  setItem: (name: string, value: string) => unlessBlocked(() => void (written.push(name), kept.set(name, value))),
  removeItem: (name: string) => unlessBlocked(() => void (written.push(name), kept.delete(name))),
})
const location = { hostname: 'dev.dotyou.cloud', host: 'dev.dotyou.cloud:3020', origin: 'https://dev.dotyou.cloud:3020', href: '' }
vi.stubGlobal('window', { localStorage, location })

const { forgetRefused, getDotYouClient, getIdentity, hasCredentials, isSignedInAs, login, logout, startUp } = await import('./auth')

const frodo = 'frodo.dotyou.cloud'
const sam = 'sam.dotyou.cloud'
const frodosSignIn = { identity: frodo, APSS: 'c2hhcmVkIHNlY3JldCAxNg==', BX0900: 'the token', 'zk-app-key': 'AAAAAAAAAAAAAAAAAAAAAA==' }

const signedInAsFrodo = async () => {
  kept.clear()
  kept.set('identity', frodo)
  kept.set('APSS', frodosSignIn.APSS)
  kept.set('BX0900', frodosSignIn.BX0900)
  await saveZkAppKey(new Uint8Array(16))
  expect(Object.fromEntries(kept)).toEqual(frodosSignIn)
}
// The name stays for the sign-in form
const signedOut = () => {
  kept.clear()
  kept.set('identity', frodo)
}
const startASignIn = async () => saveEccKey(await createEccPair())

const finalize = '/auth/finalize'
const answerOfSam = '?identity=sam.dotyou.cloud&public_key=eyJrdHkiOiJFQyJ9&salt=c2FsdA%3D%3D&state='
const cancelled = 'The sign-in was cancelled, or the answer was incomplete.'
const notFinished = 'Could not finish signing in. Please try again.'
const notHere = 'This sign-in could not be finished here. Please sign in again.'
const ended = 'Your sign-in has ended. Sign in again to sign.'
const notRead = 'Could not read the sign-in kept in this browser. Please sign in again.'

beforeEach(() => {
  blocked = false
  location.href = ''
  toldTheIdentity.mockReset()
  tokenExchange.mockReset()
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

// Rule 1: what the page shows comes from storage, read once when the page loads, without asking the identity
describe('what a page shows when it loads', () => {
  it('is the identity whose sign-in is kept, and no identity is asked', async () => {
    await signedInAsFrodo()

    expect(await startUp('/', '')).toEqual({ identity: frodo })
    expect(tokenExchange).not.toHaveBeenCalled()
    expect(toldTheIdentity).not.toHaveBeenCalled()
  })

  it('is the sign-in form when nothing is kept', async () => {
    signedOut()

    expect(await startUp('/', '')).toEqual({})
  })

  it('throws a sign-in left at the identity’s page away, on any page but the one that finishes it', async () => {
    await signedInAsFrodo()
    await startASignIn()
    expect(kept.has('ecc-pk')).toBe(true)

    expect(await startUp('/', answerOfSam)).toEqual({ identity: frodo })

    expect(Object.fromEntries(kept)).toEqual(frodosSignIn)
    expect(tokenExchange).not.toHaveBeenCalled()
  })

  // A write is an event in every other tab of the app: js-lib's own read of the identity writes a test value first
  it('reads who is signed in without writing anything to storage', async () => {
    await signedInAsFrodo()
    written.length = 0

    expect(getIdentity()).toBe(frodo)
    expect(hasCredentials()).toBe(true)
    expect(isSignedInAs(frodo)).toBe(true)
    expect(isSignedInAs(sam)).toBe(false)
    expect(getDotYouClient().getHostIdentity()).toBe(frodo)

    expect(written).toEqual([])
  })
})

// Rule 2: credentials are forgotten when the person signs out, or the identity refuses the token of the sign-in kept
describe('forgetting a sign-in', () => {
  beforeEach(signedInAsFrodo)

  it('happens at once on Sign out, and does not wait for the identity', async () => {
    const keptWhenTold: string[][] = []
    toldTheIdentity.mockImplementation(() => {
      keptWhenTold.push([...kept.keys()])
      return new Promise(() => {})
    })

    expect(await logout(frodo)).toEqual({})

    expect(hasCredentials()).toBe(false)
    expect([...kept.keys()], 'only the name, for the sign-in form').toEqual(['identity'])
    expect(keptWhenTold, 'the identity is told after, not before').toEqual([['identity']])
  })

  it('tells the identity with the token it is giving up', async () => {
    toldTheIdentity.mockResolvedValue(undefined)

    await logout(frodo)

    expect(toldTheIdentity).toHaveBeenCalledTimes(1)
    const client = toldTheIdentity.mock.calls[0][0]
    expect(client.getHostIdentity()).toBe(frodo)
    expect(client.getHeaders()).toEqual({ bx0900: 'the token' })
  })

  it('is done here also when the identity cannot be told', async () => {
    toldTheIdentity.mockRejectedValue(new Error('Network Error'))

    await logout(frodo)
    await vi.waitFor(() => expect(console.error).toHaveBeenCalled())

    expect([...kept.keys()]).toEqual(['identity'])
  })

  it('happens when the identity refuses the token, and storage still holds that sign-in', async () => {
    expect(await forgetRefused(frodo)).toEqual({ notice: ended })
    expect([...kept.keys()]).toEqual(['identity'])
  })

  it('does not happen when storage holds another identity’s sign-in by then: the page is out of date', async () => {
    kept.set('identity', sam)
    const samsSignIn = Object.fromEntries(kept)

    expect(await forgetRefused(frodo)).toBeUndefined()

    expect(Object.fromEntries(kept)).toEqual(samsSignIn)
    expect(isSignedInAs(sam)).toBe(true)
  })

  it('does not happen when storage holds no sign-in by then', async () => {
    signedOut()

    expect(await forgetRefused(frodo)).toBeUndefined()
    expect([...kept.keys()]).toEqual(['identity'])
  })

  it.each([
    ['another identity’s sign-in', () => kept.set('identity', sam)],
    ['no sign-in', signedOut],
  ])('does not happen on Sign out when storage holds %s by then, and nobody is told', async (_, change) => {
    change()
    const before = Object.fromEntries(kept)

    expect(await logout(frodo)).toBeUndefined()

    expect(Object.fromEntries(kept)).toEqual(before)
    expect(toldTheIdentity).not.toHaveBeenCalled()
  })
})

// Rule 3: a sign-in starts at the form, and only when its key is really kept
describe('starting a sign-in', () => {
  beforeEach(signedOut)

  it('sends the browser to the identity, with the key of this sign-in kept for its answer', async () => {
    expect(await login(' https://Frodo.dotyou.cloud/ ')).toBeUndefined()

    expect(location.href).toMatch(/^https:\/\/frodo\.dotyou\.cloud\/api\/v2\/youauth\/authorize\?client_id=c8f1d2a4-/)
    expect(location.href).toContain('zk_app_key=1')
    expect(kept.has('ecc-pk')).toBe(true)
  })

  it.each(['127.0.0.1', 'localhost', 'sam@evil.example', 'frodo.dotyou.cloud:8443', ''])('goes nowhere for %s', async (typed) => {
    expect(await login(typed)).toBe('not a domain name')

    expect(location.href).toBe('')
    expect(kept.has('ecc-pk')).toBe(false)
  })

  it('goes nowhere when the browser lets this site keep nothing, and says so', async () => {
    blocked = true

    expect(await login(frodo)).toBe('nothing kept')
    expect(location.href).toBe('')
  })
})

// Rule 4: the finishing page finishes a sign-in started here whose answer is whole, and touches nothing otherwise
describe('coming back from the identity', () => {
  const samsExchange = { clientAuthToken: "sam's token", sharedSecret: 'c2FtJ3Mgc2VjcmV0', zkAppKey: new Uint8Array(16).fill(7) }

  it('signs in with the answer to the sign-in started here', async () => {
    await signedInAsFrodo()
    await startASignIn()
    tokenExchange.mockResolvedValue(samsExchange)

    expect(await startUp(finalize, answerOfSam)).toEqual({ identity: sam })

    expect(tokenExchange).toHaveBeenCalledWith(sam, expect.anything(), 'eyJrdHkiOiJFQyJ9', 'c2FsdA==')
    expect(Object.fromEntries(kept)).toEqual({
      identity: sam,
      APSS: 'c2FtJ3Mgc2VjcmV0',
      BX0900: "sam's token",
      'zk-app-key': 'BwcHBwcHBwcHBwcHBwcHBw==',
    })
  })

  it('gives the identity 15 seconds for the exchange, and then keeps what it has', async () => {
    await signedInAsFrodo()
    await startASignIn()
    let answer: (exchanged: unknown) => void = () => {}
    tokenExchange.mockReturnValue(new Promise((resolve) => (answer = resolve)))
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })

    let shown: unknown = 'waiting'
    const starting = startUp(finalize, answerOfSam).then((now) => (shown = now))
    await vi.waitFor(() => expect(tokenExchange).toHaveBeenCalled())

    await vi.advanceTimersByTimeAsync(14_000)
    expect(shown).toBe('waiting')

    await vi.advanceTimersByTimeAsync(1_000)
    await starting
    expect(shown).toEqual({ identity: frodo, notice: notFinished })

    // an answer that comes after all is not used
    answer(samsExchange)
    await vi.advanceTimersByTimeAsync(0)
    expect(Object.fromEntries(kept)).toEqual(frodosSignIn)
  })

  it('takes a pending key that cannot be read as no sign-in pending, and forgets nothing', async () => {
    await signedInAsFrodo()
    kept.set('ecc-pk', 'not base64 %%%')

    expect(await startUp(finalize, answerOfSam)).toEqual({ identity: frodo })

    expect(Object.fromEntries(kept), 'the damaged key is thrown away').toEqual(frodosSignIn)
    expect(tokenExchange).not.toHaveBeenCalled()
  })

  const failures: [string, string, string][] = [
    ['the person said no', '?error=cancelled-by-user', cancelled],
    ['the answer is incomplete', '?identity=sam.dotyou.cloud&salt=c2FsdA%3D%3D', cancelled],
    ['the identity refused', '?error=app-revoked&error_description=The%20app%20was%20revoked', 'Your identity refused the sign-in (app-revoked).'],
    ['the identity failed', '?error=server-error', 'Your identity refused the sign-in (server-error).'],
    ['the answer does not work out', answerOfSam, notFinished],
  ]

  it.each(failures)('keeps the sign-in it has and says why, when %s', async (_, search, notice) => {
    await signedInAsFrodo()
    await startASignIn()
    tokenExchange.mockRejectedValue(new Error('Request failed with status code 400'))

    expect(await startUp(finalize, search)).toEqual({ identity: frodo, notice })

    expect(Object.fromEntries(kept), 'nothing kept is touched, and the key of the sign-in is thrown away').toEqual(frodosSignIn)
  })

  it.each(failures)('shows the sign-in form and says why, when signed out and %s', async (_, search, notice) => {
    signedOut()
    await startASignIn()
    tokenExchange.mockRejectedValue(new Error('Request failed with status code 400'))

    expect(await startUp(finalize, search)).toEqual({ notice })

    expect([...kept.keys()]).toEqual(['identity'])
  })

  it('writes what the identity says about its refusal to the console, not into the notice', async () => {
    signedOut()
    await startASignIn()

    await startUp(finalize, '?error=invalid-request&error_description=The%20app%20slug%20is%20taken')

    expect(console.error).toHaveBeenCalledWith(expect.stringContaining('invalid-request'), 'The app slug is taken')
  })

  it.each([
    ['a path and a query', '?identity=evil.example%2Fx%3F&public_key=eyJrdHkiOiJFQyJ9&salt=c2FsdA%3D%3D'],
    ['an IP address', '?identity=127.0.0.1&public_key=eyJrdHkiOiJFQyJ9&salt=c2FsdA%3D%3D'],
    ['a port', '?identity=sam.dotyou.cloud%3A8443&public_key=eyJrdHkiOiJFQyJ9&salt=c2FsdA%3D%3D'],
  ])('asks nobody when the identity in the answer is no domain name: %s', async (_, search) => {
    await signedInAsFrodo()
    await startASignIn()

    expect(await startUp(finalize, search)).toEqual({ identity: frodo, notice: cancelled })

    expect(tokenExchange).not.toHaveBeenCalled()
    expect(Object.fromEntries(kept)).toEqual(frodosSignIn)
  })

  it.each([
    ['an answer', answerOfSam],
    ['a refusal', '?error=access-denied'],
  ])('says it could not be finished here, when signed out and no sign-in was started here: %s', async (_, search) => {
    signedOut()

    expect(await startUp(finalize, search)).toEqual({ notice: notHere })

    expect(tokenExchange).not.toHaveBeenCalled()
    expect([...kept.keys()]).toEqual(['identity'])
  })

  it.each([
    ['an answer', answerOfSam],
    ['a refusal', '?error=access-denied'],
    ['nothing', ''],
  ])('changes nothing and says nothing, when signed in and no sign-in was started here: %s', async (_, search) => {
    await signedInAsFrodo()

    expect(await startUp(finalize, search)).toEqual({ identity: frodo })

    expect(tokenExchange).not.toHaveBeenCalled()
    expect(Object.fromEntries(kept)).toEqual(frodosSignIn)
  })

  it.each([
    ['nothing', ''],
    ['the person’s own cancel', '?error=cancelled-by-user'],
  ])('says nothing, when signed out, no sign-in was started here and the address holds %s', async (_, search) => {
    signedOut()

    expect(await startUp(finalize, search)).toEqual({})
  })
})

// Rule 5: start-up always ends, in the sign-in form when what is kept cannot be read
describe('a sign-in that cannot be read', () => {
  beforeEach(signedInAsFrodo)

  it('is forgotten, and the form says so, when a kept value is damaged', async () => {
    kept.set('APSS', 'not base64 %%%')

    expect(await startUp('/', '')).toEqual({ notice: notRead })
    expect([...kept.keys()]).toEqual(['identity'])
  })

  it('is no sign-in when it names no identity: signed out, and nothing is forgotten', async () => {
    kept.delete('identity')
    const before = Object.fromEntries(kept)

    expect(hasCredentials()).toBe(false)
    expect(await startUp('/', '')).toEqual({})
    expect(Object.fromEntries(kept)).toEqual(before)
  })

  it('is signed out when the browser lets this site keep nothing, and nothing throws', async () => {
    blocked = true

    expect(() => localStorage.getItem('APSS')).toThrow()
    expect(hasCredentials()).toBe(false)
    expect(isSignedInAs(frodo)).toBe(false)
    expect(getDotYouClient().getHeaders()).toEqual({})
    expect(await startUp('/', '')).toEqual({})
    expect(await startUp(finalize, answerOfSam)).toEqual({ notice: notHere })
    expect(await forgetRefused(frodo)).toBeUndefined()
    expect(await logout(frodo)).toBeUndefined()
  })
})
