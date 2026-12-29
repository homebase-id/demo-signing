import { describe, expect, it } from 'vitest'
import type { SignedEnvelope } from '../envelope'
import type { Answer } from '../files/answerFile'
import { identity, merry, sam } from '../files/testSupport'
import { isReplacedBy, standingOf, type Known, type Standing } from './standing'

const cancelled = { time: '2026-12-29T12:00:00Z', message: '' }

// Frodo's contract with Sam and Merry
const known = (change: Partial<Known> = {}): Known => ({
  uniqueId: 'a-unique-id',
  from: identity,
  signers: [identity, sam, merry],
  signed: [identity],
  ...change,
})
const theirs = { [identity]: 'theirs' as const, [sam]: 'theirs' as const, [merry]: 'theirs' as const }
const closed = { time: '2026-12-29T12:00:00Z', is: 'theirs' as const }
const all = (change: Partial<Known> = {}) => known({ signed: [identity, sam, merry], signatures: theirs, ...change })
const answer = (from: string, says: Answer['answer'], created = 1, contractId = 'a-unique-id'): Answer => ({
  fileId: `${from} ${created}`,
  created,
  from,
  contractId,
  answer: says,
  ...(says === 'signed' && { signed: { Envelope: { AdditionalInfo: { organizer: identity } }, Signatures: [] } as unknown as SignedEnvelope }),
})
const mayOf = ({ may }: Standing) =>
  Object.entries(may)
    .filter(([, may]) => may)
    .map(([what]) => what)

describe('how a contract stands, and what the reader may do', () => {
  it('says whether who takes their signature back could sign again: not one that is over, or that cannot be signed now', () => {
    const answers = [answer(sam, 'signed')]
    expect(standingOf(known(), sam, answers)).toMatchObject({ may: { withdraw: true, sign: false }, canBeSigned: true })
    for (const change of [{ cancelled }, { organizerDid: 'removed' as const }, { organizerDid: 'changed' as const }, { documentsMissing: true }])
      expect(standingOf(known(change), sam, answers), JSON.stringify(change)).toMatchObject({ may: { withdraw: true }, canBeSigned: false })
    expect(standingOf(all({ closed }), sam, answers).canBeSigned).toBe(false)
  })

  it.each<[string, string, Known, Answer[], Standing['is'], string[]]>([
    ['who is asked', sam, known(), [], 'waiting for you', ['sign', 'decline']],
    ['who declined', sam, known(), [answer(sam, 'declined')], 'waiting for others', ['sign']],
    ['who signed, and is not in it yet', sam, known(), [answer(sam, 'declined'), answer(sam, 'signed', 2)], 'waiting for others', ['withdraw']],
    ['who withdrew, whose signature is still in it', sam, known({ signed: [identity, sam] }), [answer(sam, 'signed'), answer(sam, 'withdrawn', 2)], 'waiting for others', ['sign']],
    ['who withdrew, and signed again', sam, known(), [answer(sam, 'withdrawn', 2), answer(sam, 'signed', 3)], 'waiting for others', ['withdraw']],
    ['the organizer who withdrew', identity, known({ signed: [] }), [answer(identity, 'withdrawn')], 'waiting for others', ['sign', 'remind', 'cancel']],
    ['who withdrew from one that is cancelled', sam, known({ cancelled }), [answer(sam, 'signed'), answer(sam, 'withdrawn', 2)], 'cancelled', []],
    ['who is in it', sam, known({ signed: [identity, sam] }), [answer(sam, 'signed')], 'waiting for others', ['withdraw']],
    ['who answered another contract', sam, known(), [answer(sam, 'signed', 1, 'another-id')], 'waiting for you', ['sign', 'decline']],
    ['who does not trust it', sam, known({ notTrusted: 'why' }), [], 'waiting for others', []],
    ['who has not got the documents yet', sam, known({ documentsMissing: true }), [], 'waiting for you', ['decline']],
    ['the organizer without the documents', identity, known({ signed: [], documentsMissing: true }), [], 'waiting for you', ['remind', 'cancel']],
    ['the organizer who signed', identity, known(), [], 'waiting for others', ['withdraw', 'remind', 'cancel']],
    ['the organizer who does not sign', identity, known({ signers: [sam], signed: [] }), [], 'waiting for others', ['remind', 'cancel']],
    ['the organizer who has not signed', identity, known({ signed: [] }), [], 'waiting for you', ['sign', 'remind', 'cancel']],
    ['the organizer it alone waits for', identity, known({ signed: [sam, merry] }), [], 'waiting for you', ['sign', 'cancel']],
    ['the organizer when somebody declined', identity, known(), [answer(sam, 'declined')], 'waiting for others', ['withdraw', 'remind', 'cancel']],
    ['the organizer when all have signed', identity, known({ signed: [identity, sam, merry] }), [], 'waiting for others', ['withdraw', 'cancel']],
    ['the organizer who is alone on it', identity, known({ signers: [identity], signed: [] }), [], 'waiting for you', ['sign', 'cancel']],
    ['who is asked, when only somebody who is no signer has signed', sam, known({ signers: [sam], signed: [merry] }), [], 'waiting for you', ['sign', 'decline']],
    ['a signer when all have signed', sam, known({ signed: [identity, sam, merry] }), [answer(sam, 'signed')], 'waiting for others', ['withdraw']],
    ['the organizer when all have signed, each with their own key', identity, all(), [], 'waiting for you', ['withdraw', 'close', 'cancel']],
    ['the organizer who does not sign, then', identity, { ...all(), signers: [sam, merry] }, [], 'waiting for you', ['close', 'cancel']],
    ['the organizer when all have signed, and one was not reached', identity, all({ signatures: { ...theirs, [sam]: 'not checked' } }), [], 'waiting for others', ['withdraw', 'cancel']],
    ['the organizer when somebody has to sign again', identity, all({ signed: [identity, merry], signatures: { ...theirs, [sam]: 'another key' } }), [], 'waiting for others', ['withdraw', 'remind', 'cancel']],
    ['the organizer when all have signed one that is not to be trusted', identity, all({ notTrusted: 'why' }), [], 'waiting for others', ['cancel']],
    ['a signer when all have signed, each with their own key', sam, all(), [answer(sam, 'signed')], 'waiting for others', ['withdraw']],
    ['the organizer of one that is closed', identity, all({ closed }), [], 'in effect', []],
    ['a signer of one that is closed', sam, all({ closed }), [answer(sam, 'signed')], 'in effect', []],
    ['a signer of one that is closed, whatever its organizer says beside it', sam, all({ closed, cancelled }), [answer(sam, 'signed')], 'in effect', []],
    ['who withdrew before it was closed all the same', sam, all({ closed }), [answer(sam, 'signed'), answer(sam, 'withdrawn', 2)], 'in effect', []],
    ['a signer of one that is closed, while that is checked', sam, all({ closed: { ...closed, is: 'checking' } }), [answer(sam, 'signed')], 'waiting for others', []],
    ['a signer of one that is closed, and that could not be checked', sam, all({ closed: { ...closed, is: 'not checked' }, cancelled }), [answer(sam, 'signed')], 'waiting for others', []],
    ['who signed one that was removed', sam, known({ signed: [identity, sam], organizerDid: 'removed' }), [answer(sam, 'signed')], 'kept', ['withdraw']],
    ['who signed one that was changed', sam, known({ signed: [identity, sam], organizerDid: 'changed' }), [answer(sam, 'signed')], 'kept', ['withdraw']],
    ['a signer when it is cancelled', sam, known({ cancelled }), [], 'cancelled', []],
    ['the organizer when it is cancelled', identity, known({ cancelled, signed: [] }), [], 'cancelled', []],
  ])('for %s', (_, reader, contract, answers, is, may) => {
    const standing = standingOf(contract, reader, answers)

    expect(standing.is).toBe(is)
    expect(mayOf(standing)).toEqual(may)
  })

  it('is not said to be signed when nothing of it can be read, and there is nothing to do with it', () => {
    const nothing = known({ signers: [], signed: [], notTrusted: 'why' })

    for (const reader of [sam, identity]) {
      expect(standingOf(nothing, reader).is).toBe('waiting for others')
      expect(mayOf(standingOf(nothing, reader))).toEqual([])
    }
  })

  it('has what the reader answered only while the contract waits for their signature', () => {
    const answers = [answer(sam, 'signed')]

    expect(standingOf(known(), sam, answers).answered).toBe('signed')
    expect(standingOf(known({ signed: [identity, sam] }), sam, answers).answered).toBeUndefined()
    expect(standingOf(known({ cancelled }), sam, answers).answered).toBeUndefined()
  })

  it.each(['checking', 'not checked'] as const)('says of nobody that they signed while whose the signature is, is "%s"', (is) => {
    const all = known({ signed: [identity, sam, merry], signatures: { [identity]: 'theirs', [sam]: is, [merry]: 'theirs' } })

    const standing = standingOf(all, sam)

    expect(standing).toMatchObject({ signatures: is, youSigned: false })
    expect(standing.signers.map((signer) => signer.is)).toEqual(['signed', is, 'signed'])
    expect(standingOf({ ...all, signatures: { [identity]: 'theirs', [merry]: 'theirs' } }, sam).signatures, 'one nothing is known of').toBe('checking')
    expect(standingOf(all, identity)).toMatchObject({ signatures: is, youSigned: true })
  })

  describe('whose signature is with another key than they publish now', () => {
    // As openContract.ts has it: signed is without them
    const old = (who: string, change: Partial<Known> = {}) => known({ signed: signers.filter((one) => one !== who), signatures: Object.fromEntries(signers.map((one) => [one, one === who ? 'another key' : 'theirs'])), ...change })
    const signers = [identity, sam, merry]
    const of = (standing: Standing, who: string) => standing.signers.find((signer) => signer.identity === who)?.is

    it('has to sign again, and it waits for them and for nobody else', () => {
      const forMerry = standingOf(old(merry, { isAnswerOld: true }), merry, [answer(merry, 'signed')])
      expect(forMerry).toMatchObject({ is: 'waiting for you', signAgain: true, youSigned: false, answered: undefined, may: { sign: true } })
      expect(of(forMerry, merry)).toBe('another key')
      const forSam = standingOf(old(merry), sam, [answer(sam, 'signed')])
      expect(forSam).toMatchObject({ is: 'waiting for others', signAgain: false, youSigned: true, may: { sign: false } })
      expect(of(forSam, merry)).toBe('another key')
      expect(standingOf(old(identity), identity), 'the organizer too').toMatchObject({ is: 'waiting for you', signAgain: true, may: { sign: true, cancel: true } })
      expect(standingOf(old(merry), identity)).toMatchObject({ is: 'waiting for others', may: { remind: true } })
    })

    it('has when they signed again, until the organizer adds that', () => {
      const standing = standingOf(old(merry, { isAnswerOld: false }), merry, [answer(merry, 'signed'), answer(merry, 'signed', 2)])
      expect(standing).toMatchObject({ is: 'waiting for others', answered: 'signed', signAgain: false, youSigned: true, may: { sign: false } })
      expect(of(standing, merry)).toBe('signed, not added')
    })

    it('has to also when the organizer never added the one before', () => {
      expect(standingOf(known({ signatures: { [identity]: 'theirs' }, isAnswerOld: true }), sam, [answer(sam, 'signed')])).toMatchObject({ is: 'waiting for you', signAgain: true, may: { sign: true } })
    })

    it('is asked to sign, and not again, when they never did: somebody made it up', () => {
      const standing = standingOf(old(merry), merry)
      expect(standing).toMatchObject({ is: 'waiting for you', signAgain: false, may: { sign: true, decline: true } })
      expect(of(standing, merry)).toBe('not signed')
    })

    it('is not asked any more when it is cancelled, and signed it all the same', () => {
      expect(standingOf(old(merry, { cancelled, isAnswerOld: true }), merry, [answer(merry, 'signed')])).toMatchObject({ is: 'cancelled', signAgain: false, youSigned: true })
    })
  })

  it('says of who withdrew, and whose signature it was closed with all the same, both: nothing changes by it', () => {
    const answers = [answer(sam, 'signed'), answer(sam, 'withdrawn', 2)]

    expect(standingOf(all({ closed }), sam, answers)).toMatchObject({ is: 'in effect', youSigned: true, withdrewTooLate: true })
    expect(standingOf(all({ closed }), sam, answers).signers[1].is).toBe('signed')
    expect(standingOf(all(), sam, answers)).toMatchObject({ is: 'waiting for others', youSigned: false, withdrewTooLate: false })
    expect(standingOf(all({ closed }), sam, [answers[0]]).withdrewTooLate).toBe(false)
  })

  describe('of a contract of somebody else’s that was not checked yet, that the reader signed it', () => {
    const saidOfSam = known({ signed: [identity, sam, merry] })

    it('is not believed without an answer of their own: it waits for them', () => {
      const waits = { is: 'waiting for you', youSigned: false }
      expect(standingOf(saidOfSam, sam)).toMatchObject(waits)
      expect(standingOf(saidOfSam, sam, [answer(sam, 'declined')])).toMatchObject({ is: 'waiting for others', answered: 'declined' })
      expect(standingOf(saidOfSam, sam, [answer(sam, 'signed', 1, 'another-id')]), 'one to another contract').toMatchObject(waits)
      expect(standingOf(saidOfSam, sam, [answer(merry, 'signed')]), "somebody else's").toMatchObject(waits)
    })

    it('is, when they gave one; and of their own contract, and when it was checked, it is known', () => {
      expect(standingOf(saidOfSam, sam, [answer(sam, 'signed')])).toMatchObject({ is: 'waiting for others', youSigned: true })
      expect(standingOf(saidOfSam, identity), 'nor to be closed, before whose the signatures are was asked').toMatchObject({ is: 'waiting for others', youSigned: true, may: { close: false } })
      expect(standingOf({ ...saidOfSam, signatures: theirs }, sam)).toMatchObject({ is: 'waiting for others', youSigned: true })
    })
  })

  it('says of a cancelled one whether the reader signed, also when the organizer did not add it', () => {
    expect(standingOf(known({ cancelled }), identity).youSigned).toBe(true)
    expect(standingOf(known({ cancelled }), sam, [answer(sam, 'signed')]).youSigned).toBe(true)
    expect(standingOf(known({ cancelled }), sam, [answer(sam, 'declined')]).youSigned).toBe(false)
  })

  it('says of each signer how it stands with them: to the organizer everybody, with the note of a decline', () => {
    const answers = [{ ...answer(sam, 'declined'), note: 'Not this year.' }, answer(merry, 'signed')]

    expect(standingOf(known(), identity, answers).signers).toEqual([
      { identity, is: 'signed' },
      { identity: sam, is: 'declined', note: 'Not this year.' },
      { identity: merry, is: 'not signed' }, // it came, and is not taken in: that is said elsewhere
    ])
    expect(standingOf(known({ cancelled }), identity, answers).signers[1], 'also of a cancelled one').toMatchObject({ is: 'declined' })
    expect(standingOf(known({ signed: [identity, sam] }), identity, answers).signers[1], 'who signed after it').toEqual({ identity: sam, is: 'signed' })
  })

  it('says to a signer of their own answer, and nothing of what another answered', () => {
    const answers = [{ ...answer(sam, 'declined'), note: 'Not this year.' }, answer(merry, 'signed')]
    const of = (reader: string) => standingOf(known(), reader, answers).signers.map(({ is, note }) => [is, note])

    expect(of(sam)).toEqual([['signed', undefined], ['declined', 'Not this year.'], ['not signed', undefined]])
    expect(of(merry)).toEqual([['signed', undefined], ['not signed', undefined], ['signed, not added', undefined]])
  })

  it('tells the organizer whose app rejected it, and why; the reader themselves can still sign when a good one came after it', () => {
    const rejected: Answer = { ...answer(sam, 'rejected', 2), rejected: { reason: 'signature', title: 'A', organizer: identity } }
    const answers = [answer(sam, 'declined'), rejected]

    expect(standingOf(known(), identity, answers)).toMatchObject({ declined: [], rejected: [{ identity: sam, reason: 'signature' }] })
    expect(standingOf(known(), identity, answers).signers[1]).toEqual({ identity: sam, is: 'rejected', reason: 'signature' })
    expect(standingOf(known(), identity, [...answers, answer(sam, 'declined', 3)]).rejected, 'who declined after it').toEqual([])
    expect(standingOf(known(), merry, answers).rejected).toEqual([])
    expect(standingOf(known(), sam, [rejected])).toMatchObject({ is: 'waiting for you', answered: undefined, may: { sign: true } })
  })

  it('tells everybody who withdrew, and the organizer alone with what note; the reader goes by their own answer, whatever the organizer says', () => {
    const withdrawn = { [sam]: '2026-12-29T12:00:00Z' }
    const answers = [answer(sam, 'signed'), { ...answer(sam, 'withdrawn', 2), note: 'I found another boat.' }]
    const of = (reader: string, change: Partial<Known>, given: Answer[]) => {
      const { signers, withdrew } = standingOf(known(change), reader, given)
      return [signers[1], withdrew]
    }

    expect(of(identity, { withdrawn }, answers)).toEqual([{ identity: sam, is: 'withdrew', note: 'I found another boat.' }, [sam]])
    expect(of(merry, { withdrawn }, [])).toEqual([{ identity: sam, is: 'withdrew' }, [sam]])
    expect(of(sam, {}, answers), 'before the organizer took it out').toEqual([{ identity: sam, is: 'withdrew', note: 'I found another boat.' }, []])
    expect(of(sam, { withdrawn }, []), 'who never signed').toEqual([{ identity: sam, is: 'not signed' }, []])
    expect(of(sam, { withdrawn }, [answers[0]]), 'who did not withdraw').toEqual([{ identity: sam, is: 'signed, not added' }, []])
    expect(of(merry, { withdrawn, signed: [identity, sam] }, []), 'who signed again').toEqual([{ identity: sam, is: 'signed' }, []])
  })

  it('tells the organizer, and nobody else, who declined, by what each answered last', () => {
    const answers = [answer(sam, 'declined'), answer(merry, 'declined'), answer(merry, 'signed', 2)]

    expect(standingOf(known(), identity, answers).declined).toEqual([sam])
    expect(standingOf(known(), merry, answers).declined).toEqual([])
    expect(standingOf(known({ signed: [identity, sam] }), identity, answers).declined, 'who signed after it').toEqual([])
    expect(standingOf(known({ cancelled }), identity, answers).declined).toEqual([])
  })
})

describe('a contract', () => {
  const deadline = '2026-12-31T22:59:59Z'
  const later = Date.parse(deadline) + 1000

  it('is overdue when its deadline is past and somebody has not signed', () => {
    expect(standingOf(known({ deadline }), sam, [], later).overdue).toBe(true)
  })

  it.each([
    ['before the deadline', known({ deadline }), Date.parse(deadline)],
    ['when everybody has signed', known({ deadline, signers: [merry], signed: [merry] }), later],
    ['when it is cancelled', known({ deadline, cancelled }), later],
    ['without a deadline', known(), later],
  ])('is not overdue %s', (_, contract, now) => {
    expect(standingOf(contract, sam, [], now).overdue).toBe(false)
  })
})

describe('the contract that another replaces', () => {
  it('is the one it names, of the same organizer', () => {
    const uniqueId = 'a7dc1f40-3d57-4d2f-8b55-0f3f7c1a2b3c'
    const replaces = { id: uniqueId, title: 'A lease' }

    expect(isReplacedBy({ uniqueId: uniqueId.replaceAll('-', ''), from: identity }, { from: identity, replaces })).toBe(true)
    expect(isReplacedBy({ uniqueId, from: sam }, { from: identity, replaces })).toBe(false)
    expect(isReplacedBy({ uniqueId: crypto.randomUUID(), from: identity }, { from: identity, replaces })).toBe(false)
    expect(isReplacedBy({ uniqueId, from: identity }, { from: identity })).toBe(false)
  })
})
