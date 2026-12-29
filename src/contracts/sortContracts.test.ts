import { describe, expect, it } from 'vitest'
import type { Answer } from '../files/answerFile'
import type { Contract } from '../files/contractFile'
import { identity, merry, sam, storedContract } from '../files/testSupport'
import { sortContracts } from './sortContracts'

const contract = (title: string, signers: string[], signed: string[], change: Partial<Contract> = {}) =>
  storedContract({ fileId: title, uniqueId: `id of ${title}`, from: sam, title, signers, signed, ...change })
const titles = (contracts: Contract[]) => contracts.map((one) => one.title)

describe('the list', () => {
  it('puts each contract in one of three: waiting for the reader, for others, or done', () => {
    const sorted = sortContracts(
      [
        contract('nobody has signed', [identity, sam], []),
        contract('the others have signed', [sam, identity, merry], [sam, merry]),
        contract('the reader has signed', [identity, sam], [identity]),
        contract('the reader is not asked', [sam, merry], [sam]),
        contract('all have signed', [identity, sam], [sam, identity]),
        contract('the reader alone', [identity], [identity]),
        contract('cancelled', [identity, sam], [], { cancelled: { time: '2026-12-29T12:00:00Z', message: '' } }),
      ],
      identity,
    )

    expect(titles(sorted.forYou)).toEqual(['nobody has signed', 'the others have signed'])
    expect(titles(sorted.forOthers)).toEqual(['the reader has signed', 'the reader is not asked'])
    expect(titles(sorted.done)).toEqual(['all have signed', 'the reader alone', 'cancelled'])
  })

  it('goes by the answers too: one the reader has answered no longer waits for them', () => {
    const answer: Answer = { fileId: 'an answer', created: 1, from: identity, contractId: 'id of a', answer: 'declined' }
    const waiting = [contract('a', [identity, sam], []), contract('b', [identity, sam], [])]

    const { forYou, forOthers } = sortContracts(waiting, identity, [answer])

    expect([titles(forYou), titles(forOthers)]).toEqual([['b'], ['a']])
  })
})
