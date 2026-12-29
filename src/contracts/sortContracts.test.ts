import { describe, expect, it } from 'vitest'
import type { SignedEnvelope } from '../envelope'
import type { Answer } from '../files/answerFile'
import type { Contract } from '../files/contractFile'
import { identity, merry, sam, storedContract } from '../files/testSupport'
import { sortContracts } from './sortContracts'

const contract = (title: string, signers: string[], signed: string[], change: Partial<Contract> = {}) =>
({ title, known: storedContract({ uniqueId: `id of ${title}`, from: sam, signers, signed, ...change }) })
const theirs = { [identity]: 'theirs' as const, [sam]: 'theirs' as const }
const closed = { time: '2026-12-29T12:00:00Z', is: 'theirs' as const }
const of = (title: string, change: Partial<Contract>) => storedContract({ uniqueId: `id of ${title}`, from: sam, signers: [identity, sam], ...change })
const answer = (title: string, says: Answer['answer']): Answer => ({ fileId: title, created: 1, from: identity, contractId: `id of ${title}`, answer: says, ...(says === 'signed' && { signed: { Envelope: { AdditionalInfo: { organizer: sam } }, Signatures: [] } as unknown as SignedEnvelope }) })
const titles = (contracts: { title: string }[]) => contracts.map((one) => one.title)

describe('the list', () => {
  it('puts each contract in one of three: waiting for the reader, for others, or done', () => {
    const sorted = sortContracts(
      [
        contract('nobody has signed', [identity, sam], []),
        contract('the others have signed', [sam, identity, merry], [sam, merry]),
        contract('the reader has signed', [identity, sam], [identity]),
        contract('the reader is not asked', [sam, merry], [sam]),
        contract('all have signed', [identity, sam], [sam, identity]),
        { title: 'the reader is to close it', known: { ...of('the reader is to close it', { from: identity, signed: [identity, sam] }), signatures: theirs } },
        { title: 'closed', known: { ...of('closed', { signed: [identity, sam] }), signatures: theirs, closed } },
        { title: 'closed over another key', known: { ...of('closed over another key', { signed: [identity] }), signatures: { ...theirs, [sam]: 'another key' as const }, closed } },
        contract('removed', [identity, sam], [identity], { organizerDid: 'removed' }),
        contract('cancelled', [identity, sam], [], { cancelled: { time: '2026-12-29T12:00:00Z', message: '' } }),
      ],
      identity,
      ['the reader has signed', 'all have signed', 'closed', 'removed'].map((title) => answer(title, 'signed')),
    )

    expect(titles(sorted.forYou)).toEqual(['nobody has signed', 'the others have signed', 'the reader is to close it'])
    expect(titles(sorted.forOthers)).toEqual(['the reader has signed', 'the reader is not asked', 'all have signed', 'closed over another key'])
    expect(titles(sorted.done)).toEqual(['closed', 'removed', 'cancelled'])
  })

  it('has one that somebody else says the reader signed, and they did not, among those that wait for them', () => {
    const { forYou, done } = sortContracts([contract('forged', [identity, sam], [sam, identity])], identity, [])

    expect([titles(forYou), titles(done)]).toEqual([['forged'], []])
  })

  it('goes by the answers too: one the reader has answered no longer waits for them', () => {
    const waiting = [contract('a', [identity, sam], []), contract('b', [identity, sam], [])]

    const { forYou, forOthers } = sortContracts(waiting, identity, [answer('a', 'declined')])

    expect([titles(forYou), titles(forOthers)]).toEqual([['b'], ['a']])
  })
})
