import { describe, expect, it } from 'vitest'
import { failureInWords, refusalOf } from './refusal'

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
