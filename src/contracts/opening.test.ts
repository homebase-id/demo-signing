import { describe, expect, it } from 'vitest'
import type { SignatureIs } from '../check/checkEnvelope'
import { storedContract } from '../files/testSupport'
import type { OpenedContract } from './openContract'
import { failedWith, isOpenedAnew, openedAs } from './opening'

const first = storedContract({ versionTag: 'one' })
const readAgain = storedContract({ versionTag: 'one' }) // the same version, from the next reading of the list
const later = storedContract({ versionTag: 'two' })
const opened = (documents?: object, sams: SignatureIs = 'theirs') => ({ documents, known: { signatures: { 'frodo.dotyou.cloud': 'theirs', 'sam.dotyou.cloud': sams } } }) as unknown as OpenedContract

describe('a contract that is open', () => {
  it('is opened anew for a later version, and not for another reading of the same one', () => {
    const open = openedAs(first, opened({}))

    expect(isOpenedAnew(open, first, later)).toBe(true)
    expect(isOpenedAnew(open, first, readAgain)).toBe(false)
  })

  it('is opened anew with each reading while its documents are on their way', () => {
    expect(isOpenedAnew(openedAs(first, opened()), first, readAgain)).toBe(true)
  })

  it('is opened anew with each reading while a signature could not be checked', () => {
    expect(isOpenedAnew(openedAs(first, opened({}, 'not checked')), first, readAgain)).toBe(true)
    expect(isOpenedAnew(openedAs(first, opened({}, 'not theirs')), first, readAgain), 'that is an answer').toBe(false)
  })

  it('that failed to open is opened anew with each reading, and not for ever with one', () => {
    const failed = failedWith({}, 'frodo.dotyou.cloud was not reached')

    expect(isOpenedAnew(failed, first, readAgain)).toBe(true)
    expect(isOpenedAnew(failed, first, first)).toBe(false)
  })

  it('stays on the screen when a later version fails to open, with why, until one opens', () => {
    const open = openedAs(first, opened({}))
    const failed = failedWith(open, 'frodo.dotyou.cloud was not reached')

    expect(failed).toEqual({ shown: open.shown, failed: 'frodo.dotyou.cloud was not reached' })
    expect(isOpenedAnew(failed, later, storedContract({ versionTag: 'two' }))).toBe(true)
    expect(openedAs(later, opened({})).failed).toBeUndefined()
  })
})
