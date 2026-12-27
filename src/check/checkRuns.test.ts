import { describe, expect, it } from 'vitest'
import type { EnvelopeCheck } from './checkEnvelope'
import { answered, finished, isCheckingFor, noCheck, shownFor, started, type CheckRun } from './checkRuns'

const result = (...keys: string[]) =>
  ({ read: true, intact: true, contents: [], signatures: keys.map((is) => ({ identity: 'a.b', time: '', key: { is } })), closures: [] }) as EnvelopeCheck

describe('the check that is shown', () => {
  it('is nothing before a check, and Check is free', () => {
    expect(shownFor(noCheck, '', '')).toBeUndefined()
    expect(isCheckingFor(noCheck, '', '')).toBe(false)
  })

  it('is the result of the text in the box, as far as it has come', () => {
    let state: CheckRun = started(1, 'A', '')
    expect(shownFor(state, 'A', '')).toBeUndefined()
    expect(isCheckingFor(state, 'A', '')).toBe(true)

    state = answered(state, 1, result('asking'))
    expect(shownFor(state, 'A', '')).toEqual(result('asking'))

    state = finished(answered(state, 1, result('published')), 1)
    expect(shownFor(state, 'A', '')).toEqual(result('published'))
    expect(isCheckingFor(state, 'A', '')).toBe(false)
  })

  it('is not shown for another text, and Check is free for that text', () => {
    const state = answered(started(1, 'A', ''), 1, result('asking'))

    expect(shownFor(state, 'B', '')).toBeUndefined()
    expect(isCheckingFor(state, 'B', '')).toBe(false)
  })

  it('keeps the answers that come while the box holds another text, and shows them when the text is back', () => {
    let state = answered(started(1, 'A', ''), 1, result('asking'))

    // the box holds B now; A's identity answers, and A's check ends
    state = finished(answered(state, 1, result('published')), 1)

    expect(shownFor(state, 'B', '')).toBeUndefined()
    expect(shownFor(state, 'A', ''), 'not "asking" for good').toEqual(result('published'))
    expect(isCheckingFor(state, 'A', '')).toBe(false)
  })

  it('drops the answers of an earlier check once a later one has started, so they do not take its place', () => {
    // A's check runs; then B's check is started
    let state = answered(started(2, 'B', ''), 2, result('asking'))

    state = finished(answered(state, 1, result('published')), 1)

    expect(shownFor(state, 'B', '')).toEqual(result('asking'))
    expect(isCheckingFor(state, 'B', '')).toBe(true)
    // back at A there is nothing to show and nothing running: Check runs again
    expect(shownFor(state, 'A', '')).toBeUndefined()
    expect(isCheckingFor(state, 'A', '')).toBe(false)
  })

  it('is not shown when only the text given with the envelope has changed, and Check is free again', () => {
    const state = finished(answered(started(1, 'A', 'Hello'), 1, result('published')), 1)

    expect(shownFor(state, 'A', 'Hello')).toEqual(result('published'))
    expect(shownFor(state, 'A', 'Hello!')).toBeUndefined()
    expect(shownFor(state, 'A', '')).toBeUndefined()
    expect(isCheckingFor(started(2, 'A', 'Hello'), 'A', 'Hello!')).toBe(false)
  })

  it('shows that a check failed for the text it failed for', () => {
    const state = finished(answered(started(1, 'A', ''), 1, 'failed'), 1)

    expect(shownFor(state, 'A', '')).toBe('failed')
    expect(shownFor(state, 'B', '')).toBeUndefined()
  })
})
