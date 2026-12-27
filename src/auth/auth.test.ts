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
let blocked = false
const unlessBlocked = <Result>(touch: () => Result) => {
  if (blocked) throw new DOMException('The operation is insecure.', 'SecurityError')
  return touch()
}
vi.stubGlobal('localStorage', {
  getItem: (name: string) => unlessBlocked(() => kept.get(name) ?? null),
  setItem: (name: string, value: string) => unlessBlocked(() => void kept.set(name, value)),
  removeItem: (name: string) => unlessBlocked(() => void kept.delete(name)),
})
vi.stubGlobal('window', { localStorage, location: { hostname: 'dev.dotyou.cloud' } })

const { abandonSignIn, finishSignIn, forgetSignIn, getDotYouClient, hasCredentials, isSignedInAs, logout } = await import('./auth')

const signedInAsFrodo = async () => {
  kept.clear()
  kept.set('identity', 'frodo.dotyou.cloud')
  kept.set('APSS', 'c2hhcmVkIHNlY3JldCAxNg==')
  kept.set('BX0900', 'the token')
  await saveZkAppKey(new Uint8Array(16))
}
const startASignIn = async () => saveEccKey(await createEccPair())
const answerOfSam = '?identity=sam.dotyou.cloud&public_key=eyJrdHkiOiJFQyJ9&salt=c2FsdA%3D%3D&state='

describe('coming back from the identity', () => {
  beforeEach(async () => {
    tokenExchange.mockReset()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await signedInAsFrodo()
  })
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it.each([
    ['an answer', answerOfSam],
    ['a refusal', '?error=access-denied'],
    ['nothing', ''],
  ])('keeps the sign-in it has, and asks no identity, when no sign-in was started here: %s', async (_, search) => {
    const before = new Map(kept)

    expect(await finishSignIn(search)).toEqual({ is: 'none pending' })

    expect(kept).toEqual(before)
    expect(isSignedInAs('frodo.dotyou.cloud')).toBe(true)
    expect(tokenExchange).not.toHaveBeenCalled()
  })

  it('signs in with the answer to the sign-in started here, and keeps its token, secret and app key', async () => {
    await startASignIn()
    tokenExchange.mockResolvedValue({ clientAuthToken: "sam's token", sharedSecret: 'c2FtJ3Mgc2VjcmV0', zkAppKey: new Uint8Array(16).fill(7) })

    expect(await finishSignIn(answerOfSam)).toEqual({ is: 'signed in' })

    expect(tokenExchange).toHaveBeenCalledWith('sam.dotyou.cloud', expect.anything(), 'eyJrdHkiOiJFQyJ9', 'c2FsdA==')
    expect(Object.fromEntries(kept)).toEqual({
      identity: 'sam.dotyou.cloud',
      APSS: 'c2FtJ3Mgc2VjcmV0',
      BX0900: "sam's token",
      'zk-app-key': 'BwcHBwcHBwcHBwcHBwcHBw==',
    })
    expect(isSignedInAs('sam.dotyou.cloud')).toBe(true)
    expect(isSignedInAs('frodo.dotyou.cloud')).toBe(false)
  })

  it.each([
    ['the person said no', '?error=cancelled-by-user', 'The sign-in was cancelled, or the answer was incomplete.'],
    ['the answer is incomplete', '?identity=sam.dotyou.cloud', 'The sign-in was cancelled, or the answer was incomplete.'],
    ['the identity refused', '?error=app-revoked&error_description=The%20app%20was%20revoked', 'Your identity refused the sign-in (app-revoked).'],
    ['the identity failed', '?error=server-error', 'Your identity refused the sign-in (server-error).'],
  ])('says why and forgets the sign-in from before and the one started, when %s', async (_, search, notice) => {
    await startASignIn()

    expect(await finishSignIn(search)).toEqual({ is: 'failed', notice })

    expect([...kept.keys()], 'only the name, for the sign-in form').toEqual(['identity'])
    expect(tokenExchange).not.toHaveBeenCalled()
  })

  it('writes what the identity says about its refusal to the console, not into the notice', async () => {
    await startASignIn()

    const end = await finishSignIn('?error=invalid-request&error_description=The%20app%20slug%20is%20taken')

    expect(end).toEqual({ is: 'failed', notice: 'Your identity refused the sign-in (invalid-request).' })
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining('invalid-request'), 'The app slug is taken')
  })

  it('says it could not finish, and forgets both, when the answer does not work out', async () => {
    await startASignIn()
    tokenExchange.mockRejectedValue(new Error('Request failed with status code 400'))

    expect(await finishSignIn(answerOfSam)).toEqual({ is: 'failed', notice: 'Could not finish signing in. Please try again.' })

    expect([...kept.keys()]).toEqual(['identity'])
  })

  it('finds nothing pending once a sign-in that was started is abandoned, and keeps the sign-in it has', async () => {
    await startASignIn()
    const before = new Map(kept)

    abandonSignIn()

    expect([...before.keys()].filter((name) => !kept.has(name))).toEqual(['ecc-pk'])
    expect(await finishSignIn(answerOfSam)).toEqual({ is: 'none pending' })
    expect(isSignedInAs('frodo.dotyou.cloud')).toBe(true)
  })
})

describe('whose sign-in is kept here', () => {
  beforeEach(signedInAsFrodo)

  it('is the identity that signed in, and nobody else', () => {
    expect(isSignedInAs('frodo.dotyou.cloud')).toBe(true)
    expect(isSignedInAs('sam.dotyou.cloud')).toBe(false)
  })

  it('is somebody else once another tab has signed in as them', () => {
    kept.set('identity', 'sam.dotyou.cloud')

    expect(isSignedInAs('frodo.dotyou.cloud')).toBe(false)
  })

  it('is nobody once signed out', async () => {
    await forgetSignIn()

    expect(isSignedInAs('frodo.dotyou.cloud')).toBe(false)
  })
})

describe('with site storage blocked', () => {
  beforeEach(async () => {
    await signedInAsFrodo()
    blocked = true
  })
  afterEach(() => {
    blocked = false
    vi.restoreAllMocks()
  })

  it('is signed out, and nothing throws', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})

    expect(() => localStorage.getItem('APSS')).toThrow()
    expect(hasCredentials()).toBe(false)
    expect(isSignedInAs('frodo.dotyou.cloud')).toBe(false)
    expect(getDotYouClient().getHeaders()).toEqual({})
    expect(await finishSignIn(answerOfSam)).toEqual({ is: 'none pending' })
    expect(() => abandonSignIn()).not.toThrow()
    await expect(forgetSignIn()).resolves.toBeUndefined()
  })
})

describe('signing out', () => {
  beforeEach(async () => {
    toldTheIdentity.mockReset()
    kept.clear()
    kept.set('identity', 'frodo.dotyou.cloud')
    kept.set('APSS', 'c2hhcmVkIHNlY3JldCAxNg==')
    kept.set('BX0900', 'the token')
    kept.set('ecc-pk', 'the key of a sign-in that did not finish')
    await saveZkAppKey(new Uint8Array(16))
    expect([...kept.keys()].sort()).toEqual(['APSS', 'BX0900', 'ecc-pk', 'identity', 'zk-app-key'])
  })

  it('forgets the sign-in here at once, and does not wait for the identity', async () => {
    const whatWasKeptThen: string[][] = []
    toldTheIdentity.mockImplementation(() => {
      whatWasKeptThen.push([...kept.keys()])
      return new Promise(() => {})
    })

    await logout()

    expect(hasCredentials()).toBe(false)
    expect([...kept.keys()], 'only the name, for the sign-in form').toEqual(['identity'])
    expect(whatWasKeptThen, 'the identity is told after, not before').toEqual([['identity']])
  })

  it('tells the identity with the token it is giving up', async () => {
    toldTheIdentity.mockResolvedValue(undefined)

    await logout()

    expect(toldTheIdentity).toHaveBeenCalledTimes(1)
    const client = toldTheIdentity.mock.calls[0][0]
    expect(client.getHostIdentity()).toBe('frodo.dotyou.cloud')
    expect(client.getHeaders()).toEqual({ bx0900: 'the token' })
  })

  it('is signed out here also when the identity cannot be told', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    toldTheIdentity.mockRejectedValue(new Error('Network Error'))

    await logout()
    await vi.waitFor(() => expect(error).toHaveBeenCalled())

    expect([...kept.keys()]).toEqual(['identity'])
    error.mockRestore()
  })

  it('forgets a sign-in that ended without telling anybody', async () => {
    await forgetSignIn()

    expect([...kept.keys()]).toEqual(['identity'])
    expect(toldTheIdentity).not.toHaveBeenCalled()
  })
})
