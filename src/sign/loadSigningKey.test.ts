import { AxiosError, type AxiosResponse } from 'axios'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { answerLimit, loadSigningKey } from './loadSigningKey'

const answered = (status: number) =>
  new AxiosError(`Request failed with status code ${status}`, 'ERR_BAD_RESPONSE', undefined, {}, { status } as AxiosResponse)

const failing = (error: unknown) => () => Promise.reject(error)
const theirs = () => true

describe("getting the app's signing key", () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('gives the key when the app has its copy and this device opens it', async () => {
    const key = { publicKeyJwk: '{}' }

    expect(await loadSigningKey(async () => key, theirs)).toEqual({ is: 'here', key })
    expect(console.error).not.toHaveBeenCalled()
  })

  it('says the app was not given the key when it has no copy, and gives nothing to sign with', async () => {
    const load = await loadSigningKey(async () => undefined, theirs)

    expect(load).toEqual({ is: 'not given' })
    expect('key' in load).toBe(false)
  })

  it('says signed out, and gives no key, when the sign-in kept here has become somebody else’s', async () => {
    const anothersKey = { publicKeyJwk: '{}' }
    const asked: string[] = []
    const notTheirs = () => {
      asked.push('after the key was got')
      return false
    }

    expect(await loadSigningKey(async () => anothersKey, notTheirs)).toEqual({ is: 'signed out' })
    expect(await loadSigningKey(async () => undefined, notTheirs)).toEqual({ is: 'signed out' })
    expect(asked.length).toBe(2)
  })

  it.each([401, 403])('says signed out when the identity answers %i', async (status) => {
    expect(await loadSigningKey(failing(answered(status)), theirs)).toEqual({ is: 'signed out' })
  })

  it.each([500, 502, 503])('says the identity was not reached when its server fails with %i', async (status) => {
    expect(await loadSigningKey(failing(answered(status)), theirs)).toEqual({ is: 'not reached' })
  })

  it('says the identity was not reached when it leaves the request open past the limit', async () => {
    vi.useFakeTimers()
    try {
      const load = loadSigningKey(() => new Promise<never>(() => {}), theirs)
      await vi.advanceTimersByTimeAsync(answerLimit - 1)
      let settled = false
      void load.then(() => (settled = true))
      await vi.advanceTimersByTimeAsync(0)
      expect(settled).toBe(false)

      await vi.advanceTimersByTimeAsync(1)
      expect(await load).toEqual({ is: 'not reached' })
    } finally {
      vi.useRealTimers()
    }
  })

  it('says the identity was not reached when there was no answer', async () => {
    expect(await loadSigningKey(failing(new AxiosError('Network Error', 'ERR_NETWORK')), theirs)).toEqual({ is: 'not reached' })
    expect(await loadSigningKey(failing(new AxiosError('timeout of 10000ms exceeded', 'ECONNABORTED')), theirs)).toEqual({
      is: 'not reached',
    })
  })

  it.each([
    ['the copy does not open with this device’s key', new Error("The app's copy of the signing key does not open with this device's zero-knowledge app key")],
    ['this device holds no key to open it with', new Error('This device holds no zero-knowledge app key to open the signing key with')],
    ['the identity answers 404', answered(404)],
    ['something that is no error is thrown', 'oops'],
    ['nothing is thrown', undefined],
  ])('says the key cannot be opened when %s', async (_, error) => {
    expect(await loadSigningKey(failing(error), theirs)).toEqual({ is: 'not opened' })
  })

  it('never gives a message, and writes what went wrong to the console', async () => {
    const error = new Error('This device holds no zero-knowledge app key to open the signing key with')

    const load = await loadSigningKey(failing(error), theirs)

    expect(Object.keys(load)).toEqual(['is'])
    expect(console.error).toHaveBeenCalledWith(error)
  })
})
