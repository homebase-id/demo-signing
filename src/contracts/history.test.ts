import { afterEach, describe, expect, it, vi } from 'vitest'
import { answersIn, identity, merry, sam } from '../files/testSupport'
import { historyOf } from './history'
import { cancelContract, remindSigners } from './organizeContract'
import { aContract, openedAt, sign, takeInAt } from './testSupport'

afterEach(() => vi.useRealTimers())
const at = (time: string) => vi.setSystemTime(new Date(time))

describe('the history of a contract', () => {
  it('says when it was sent, signed by whom, reminded and cancelled, in the order it happened', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    at('2026-12-01T09:00:00Z')
    const { frodo, sams } = await aContract([identity, sam, merry])
    at('2026-12-02T10:00:00Z')
    await sign(sams)
    // The answer reaches the organizer, who takes it in
    frodo.receive(answersIn(sams)[0])
    at('2026-12-03T11:00:00Z')
    await takeInAt(frodo)
    await remindSigners(frodo.name, (await openedAt(frodo)).contract)
    at('2026-12-04T12:00:00Z')
    await cancelContract(frodo.name, (await openedAt(frodo)).contract, 'We sell it to Bilbo.')

    const { contract, opened } = await openedAt(frodo)
    expect(historyOf(contract, opened)).toEqual([
      { what: 'sent', who: identity, time: '2026-12-01T09:00:00Z' },
      { what: 'signed', who: identity, time: '2026-12-01T09:00:00Z' },
      { what: 'signed', who: sam, time: '2026-12-02T10:00:00Z' },
      { what: 'reminded', who: identity, time: '2026-12-03T11:00:00Z' },
      { what: 'cancelled', who: identity, time: '2026-12-04T12:00:00Z' },
    ])
  })

  it('says when somebody withdrew, and that they signed again after it', () => {
    const [withdrawnAt, signedAt] = ['2026-12-02T10:00:00Z', '2026-12-02T10:00:00Z']
    const withdrawn = { [sam]: withdrawnAt, [merry]: '2026-12-01T10:00:00Z' }

    expect(historyOf({ from: identity, withdrawn }, { known: {}, signers: [{ identity: sam, signedAt, signature: 'theirs' }, { identity: merry }] })).toEqual([
      { what: 'withdrawn', who: merry, time: '2026-12-01T10:00:00Z' },
      { what: 'withdrawn', who: sam, time: withdrawnAt },
      { what: 'signed again', who: sam, time: signedAt },
    ])
  })

  it('says of a time that cannot be right that it is not', () => {
    const signedAt = '2199-12-02T10:00:00Z'
    expect(historyOf({ from: identity }, { known: {}, signers: [{ identity: sam, signedAt, isTimeWrong: true, signature: 'theirs' }] })).toEqual([
      { what: 'signed', who: sam, time: signedAt, isTimeWrong: true },
    ])
  })

  it('leaves out what the contract does not hold', () => {
    expect(historyOf({ from: identity }, { known: {}, signers: [{ identity: sam }] })).toEqual([])
    const signedAt = '2026-12-02T10:00:00Z'
    for (const signature of ['checking', 'another key', 'not checked'] as const)
      expect(historyOf({ from: identity }, { known: {}, signers: [{ identity: sam, signedAt, signature }] }), `a signature: ${signature}`).toEqual([])
    const cancelled = { time: '2026-12-04T12:00:00Z', message: '' }
    expect(historyOf({ from: identity, cancelled }, { known: {}, signers: [] })).toEqual([{ what: 'cancelled', who: identity, time: cancelled.time }])
  })
})
