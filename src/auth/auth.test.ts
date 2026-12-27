import { saveZkAppKey } from '@homebase-id/js-lib/core'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// What the identity is told, and when: the sign-out call never answers here
const toldTheIdentity = vi.hoisted(() => vi.fn())
vi.mock('@homebase-id/js-lib/auth', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@homebase-id/js-lib/auth')>()),
  logout: toldTheIdentity,
}))

const kept = new Map<string, string>()
vi.stubGlobal('localStorage', {
  getItem: (name: string) => kept.get(name) ?? null,
  setItem: (name: string, value: string) => void kept.set(name, value),
  removeItem: (name: string) => void kept.delete(name),
})
vi.stubGlobal('window', { localStorage, location: { hostname: 'dev.dotyou.cloud' } })

const { forgetSignIn, hasCredentials, logout } = await import('./auth')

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
