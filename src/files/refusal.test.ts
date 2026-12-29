import { describe, expect, it, vi } from 'vitest'
import { NotTheirSignIn } from '../auth/auth'
import { EnvelopeRefused } from '../envelope'
import { failureInWords, failureToShow, NoDriveKey, NotDone, NothingGiven, refusalOf } from './refusal'

const frodo = 'frodo.dotyou.cloud'

describe("the server's refusal", () => {
  it('is its own words and the status', () => {
    const error = { response: { status: 403, data: { title: 'No access to the drive', status: 403 } } }

    expect(refusalOf(error)).toBe('No access to the drive (403)')
    expect(failureInWords('Could not store the files', frodo, error)).toBe(
      'Could not store the files. frodo.dotyou.cloud refused: No access to the drive (403)',
    )
  })

  it.each([
    ['no words', { response: { status: 403, data: '' } }],
    ['words that are encrypted', { response: { status: 403, data: { iv: 'aXY=', data: 'ZGF0YQ==' } } }],
    ['a title that is no text', { response: { status: 403, data: { title: 7 } } }],
  ])('is the status alone when the server sent %s', (_, error) => {
    expect(refusalOf(error)).toBe('status 403')
  })

  it.each([
    ['an identity that did not answer', { isAxiosError: true, message: 'Network Error' }],
    ['an error of this browser', new TypeError('x is not a function')],
    ['nothing', undefined],
  ])('is none for %s, and the line says so', (_, error) => {
    expect(refusalOf(error)).toBeUndefined()
    expect(failureInWords('Could not list your signed files', frodo, error)).toBe(
      'Could not list your signed files. Something went wrong in this browser, or frodo.dotyou.cloud was not reached.',
    )
  })
})

describe('what failed, for the screen', () => {
  it('is the line, with the error written to the console, and the sign-in is left as it is', () => {
    const written = vi.spyOn(console, 'error').mockImplementation(() => {})
    const onSignInEnded = vi.fn()
    const error = { response: { status: 403, data: { title: 'No access to the drive' } } }

    expect(failureToShow('Not stored', frodo, error, onSignInEnded)).toBe('Not stored. frodo.dotyou.cloud refused: No access to the drive (403)')
    expect(written.mock.calls).toEqual([[error]])
    expect(onSignInEnded, 'a refusal by the identity ends no sign-in').not.toHaveBeenCalled()
    written.mockRestore()
  })

  it.each([new NotDone('Nobody was sent the new one.'), new EnvelopeRefused('Nobody was sent the new one.')])('is the sentence that a %s was given', (error) => {
    expect(failureInWords('Not cancelled', frodo, error)).toBe('Not cancelled. Nobody was sent the new one.')
  })

  it('is no line when the identity no longer takes the token (401): the sign-in is ended instead', () => {
    const onSignInEnded = vi.fn()

    expect(failureToShow('Not stored', frodo, { response: { status: 401 } }, onSignInEnded)).toBeUndefined()
    expect(onSignInEnded).toHaveBeenCalledTimes(1)
  })

  it('says that the identity gave nothing when a read came back empty: whether it refused is not known', () => {
    const written = vi.spyOn(console, 'error').mockImplementation(() => {})

    expect(failureToShow('Could not check these files', frodo, new NothingGiven('nothing'), vi.fn())).toBe(
      'Could not check these files. frodo.dotyou.cloud gave nothing: it refused, or what was asked for is gone.',
    )
    written.mockRestore()
  })

  it('says to sign out and sign in again when this browser does not hold the key of the drive, and leaves the sign-in as it is', () => {
    const written = vi.spyOn(console, 'error').mockImplementation(() => {})
    const onSignInEnded = vi.fn()

    expect(failureToShow('Not stored', frodo, new NoDriveKey('no key'), onSignInEnded)).toBe(
      'Not stored. This browser does not hold the key to your contracts. Sign out and sign in again.',
    )
    expect(onSignInEnded).not.toHaveBeenCalled()
    written.mockRestore()
  })

  it('is no line when the sign-in kept is no longer theirs: the sign-in is ended instead', () => {
    const onSignInEnded = vi.fn()

    expect(failureToShow('Not stored', frodo, new NotTheirSignIn('not theirs'), onSignInEnded)).toBeUndefined()
    expect(onSignInEnded).toHaveBeenCalledTimes(1)
  })
})
