import { describe, expect, it } from 'vitest'
import type { Answer } from '../files/answerFile'
import type { Contract } from '../files/contractFile'
import { identity, sam } from '../files/testSupport'
import { isOverdue, sortContracts } from './sortContracts'

const merry = 'merry.dotyou.cloud'
const contract = (title: string, signers: string[], signed: string[], change: Partial<Contract> = {}): Contract => ({
  fileId: title,
  uniqueId: `id of ${title}`,
  versionTag: 'a-version-tag',
  created: 0,
  from: sam,
  title,
  message: '',
  signers,
  signed,
  files: [],
  header: { fileMetadata: {}, sharedSecretEncryptedKeyHeader: undefined },
  ...change,
})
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
      ],
      identity,
    )

    expect(titles(sorted.forYou)).toEqual(['nobody has signed', 'the others have signed'])
    expect(titles(sorted.forOthers)).toEqual(['the reader has signed', 'the reader is not asked'])
    expect(titles(sorted.done)).toEqual(['all have signed', 'the reader alone'])
  })

  it('goes by the names: a signature of somebody who is not a signer finishes nothing', () => {
    expect(titles(sortContracts([contract('a', [identity], [merry])], identity).forYou)).toEqual(['a'])
  })
})

describe('a contract the reader has answered', () => {
  const answer = (change: Partial<Answer> = {}): Answer => ({
    fileId: 'an answer',
    created: 1,
    from: identity,
    contractId: 'id of a',
    answer: 'signed',
    ...change,
  })
  const waiting = [contract('a', [identity, sam], [])]

  it.each(['signed', 'declined'] as const)('no longer waits for them: %s', (kind) => {
    expect(titles(sortContracts(waiting, identity, [answer({ answer: kind })]).forOthers)).toEqual(['a'])
  })

  it.each([
    ['another contract', { contractId: 'id of b' }],
    ['this one, and is of somebody else', { from: sam }],
  ])('still waits when the answer is to %s', (_, change) => {
    expect(titles(sortContracts(waiting, identity, [answer(change)]).forYou)).toEqual(['a'])
  })
})

describe('a contract', () => {
  const deadline = '2026-12-31T22:59:59Z'
  const later = Date.parse(deadline) + 1000

  it('is overdue when its deadline is past and somebody has not signed', () => {
    expect(isOverdue(contract('a', [identity, sam], [sam], { deadline }), later)).toBe(true)
  })

  it.each([
    ['before the deadline', contract('a', [identity, sam], [sam], { deadline }), Date.parse(deadline)],
    ['when everybody has signed', contract('a', [sam], [sam], { deadline }), later],
    ['without a deadline', contract('a', [identity, sam], []), later],
  ])('is not overdue %s', (_, one, now) => {
    expect(isOverdue(one, now)).toBe(false)
  })
})
