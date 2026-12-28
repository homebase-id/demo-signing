import { describe, expect, it, vi } from 'vitest'
import { answerOf, finalize, frodo, location, notHere } from './testSupport'

// A browser that lets this site keep nothing. A file of its own: js-lib remembers for a page that storage works
const refused = () => {
  throw new DOMException('The operation is insecure.', 'SecurityError')
}
vi.stubGlobal('localStorage', { getItem: refused, setItem: refused, removeItem: refused })
vi.stubGlobal('window', { localStorage, location })

const { forgetRefused, getDotYouClient, hasCredentials, isSignedInAs, login, logout, startUp } = await import('./auth')

describe('when the browser lets this site keep nothing', () => {
  it('a sign-in goes nowhere, and says so', async () => {
    expect(await login(frodo)).toBe('nothing kept')
    expect(location.href).toBe('')
  })

  it('the page is signed out, and nothing throws', async () => {
    expect(() => localStorage.getItem('APSS')).toThrow()
    expect(hasCredentials()).toBe(false)
    expect(isSignedInAs(frodo)).toBe(false)
    expect(getDotYouClient().getHeaders()).toEqual({})
    expect(await startUp('/', '')).toEqual({})
    expect(await startUp(finalize, answerOf('sam.dotyou.cloud'))).toEqual({ notice: notHere })
    expect(await forgetRefused(frodo)).toBeUndefined()
    expect(await logout(frodo)).toBeUndefined()
  })
})
