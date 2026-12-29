import { describe, expect, it } from 'vitest'
import type { SignedEnvelope } from '../envelope'
import type { Answer } from '../files/answerFile'
import { dayInWords } from './deadline'
import { standingOf } from './standing'
import type { Delivery } from './delivery'
import { whereItStands } from './whereItStands'

const frodo = 'frodo.dotyou.cloud'
const sam = 'sam.dotyou.cloud'
const merry = 'merry.dotyou.cloud'
const contract = { uniqueId: 'a', from: frodo, signers: [frodo, sam, merry], signed: [frodo] }
const answer = (from: string, is: Answer['answer']): Answer => ({ fileId: 'f', created: 1, from, contractId: 'a', answer: is, ...(is === 'signed' && { signed: { Envelope: { AdditionalInfo: { organizer: frodo } }, Signatures: [] } as unknown as SignedEnvelope }) })

const kinds = ['signed', 'withdrawn', 'declined'] as const
const arrived = [{ to: {} }, ...kinds.map((is) => ({ answer: is, to: {} }))]
const lineFor = (reader: string, change: object = {}, answers: Answer[] = [], justDone?: Parameters<typeof whereItStands>[3], deliveries: Delivery[] | undefined = arrived) => {
  const known = { ...contract, ...change }
  return whereItStands(known, reader, standingOf(known, reader, answers), justDone, deliveries)
}

describe('the line beside the buttons', () => {
  it('is none for who is asked to sign, or when the contract is cancelled', () => {
    expect(lineFor(sam)).toBeUndefined()
    expect(lineFor(frodo, { signed: [] })).toBeUndefined()
    expect(lineFor(sam, { cancelled: { time: '2026-12-31T10:00:00Z', message: '' } })).toBeUndefined()
  })

  it('says what happens next to who signed, at once and later', () => {
    const signed = { icon: 'checkCircle', title: 'Signed', text: `Your signature is added to the contract when ${frodo} opens this app.` }
    expect(lineFor(sam, {}, [], 'signed'), 'a moment ago').toEqual({ ...signed, text: `Your signature is on its way to ${frodo}.` })
    expect(lineFor(sam, {}, [answer(sam, 'signed')], 'signed')).toEqual(signed)
    expect(lineFor(sam, {}, [answer(sam, 'signed')])).toEqual(signed)
    const opened = (...by: string[]) => ({ signed: by, signatures: Object.fromEntries(by.map((one) => [one, 'theirs'])) })
    expect(lineFor(sam, opened(frodo, sam))).toMatchObject({ title: 'You signed', text: 'Not in effect: 2 of 3 signed' })
    expect(lineFor(sam, opened(frodo, sam, merry))).toMatchObject({ title: 'You signed', text: `Not in effect: everyone has signed, waiting for ${frodo} to close it` })
  })

  it('is not in effect, and waits for nobody, when the organizer removed or changed it after you signed', () => {
    const signed = { signed: [frodo, sam], signatures: { [frodo]: 'theirs', [sam]: 'theirs' } }
    for (const organizerDid of ['removed', 'changed']) expect(lineFor(sam, { ...signed, organizerDid }), organizerDid).toEqual({ icon: 'checkCircle', title: 'You signed', text: 'Not in effect: 2 of 3 signed' })
    expect(lineFor(sam, { ...signed, signers: [frodo, sam], organizerDid: 'removed' })).toMatchObject({ title: 'You signed', text: 'Not in effect: everyone has signed, and it was not closed' })
  })

  const all = { signed: [frodo, sam, merry], signatures: { [frodo]: 'theirs', [sam]: 'theirs', [merry]: 'theirs' } }
  const closed = (is: string) => ({ ...all, closed: { time: `${new Date().getFullYear()}-12-29T12:00:00Z`, is } })

  it('asks the organizer to close it when everybody has signed, and says what that does', () => {
    expect(lineFor(frodo, all)).toEqual({ icon: 'edit', title: 'Everyone has signed. Close the contract', text: 'It takes effect then, and nobody can withdraw any more.' })
    expect(lineFor(frodo, { ...all, signers: [sam, merry], signed: [sam, merry] })).toMatchObject({ title: 'Everyone has signed. Close the contract' })
    expect(lineFor(frodo, all, [], 'closed')).toMatchObject({ title: 'The contract is closed' })
    const sams = { ...all, signatures: { ...all.signatures, [sam]: 'not checked' } }
    expect(lineFor(frodo, sams), 'not while a signature could not be checked').toMatchObject({ text: 'Not in effect: 2 of 3 signed, and not every signature could be checked now' })
  })

  it('says to everybody that it is in effect once it is closed, by whom and when, also when its organizer says that it is cancelled', () => {
    const inEffect = `In effect: signed by everyone, closed by ${frodo} on ${dayInWords(closed('theirs').closed.time)}`
    for (const reader of [frodo, sam, merry]) expect(lineFor(reader, closed('theirs')), reader).toEqual({ icon: 'checkCircle', title: inEffect })
    expect(lineFor(sam, { ...closed('theirs'), cancelled: { time: '2026-12-31T10:00:00Z', message: '' } })).toMatchObject({ title: inEffect })
    const tooLate = lineFor(sam, closed('theirs'), [answer(sam, 'signed'), { ...answer(sam, 'withdrawn'), created: 2 }])
    expect(tooLate).toEqual({ icon: 'checkCircle', title: inEffect, text: `You withdrew your signature, and ${frodo} closed it all the same. Your signed withdrawal stays among your files.` })
  })

  it('says that it is in effect only when the closing and every signature are known to be theirs, and else why that is not known', () => {
    const is = (state: string) => lineFor(sam, { ...closed(state), signatures: { [frodo]: 'checking', [sam]: 'checking', [merry]: 'checking' } })?.title
    expect(is('checking')).toBe('Checking the signatures…')
    const line = (closing: string, ofSigners: object) => lineFor(sam, { ...closed(closing), signatures: { ...all.signatures, ...ofSigners } }, [answer(sam, 'signed')])?.title
    const notKnown = 'Not known to be in effect: '
    expect(line('theirs', { [merry]: 'not checked' })).toBe(`${notKnown}${merry} could not be asked for their key`)
    expect(line('not checked', { [frodo]: 'not checked', [merry]: 'not checked' })).toBe(`${notKnown}${frodo}, ${merry} could not be asked for their key`)
    expect(line('theirs', { [merry]: 'another key' })).toBe(`${notKnown}the signature of ${merry} is with a key they do not publish now`)
    expect(line('theirs', { [sam]: 'another key', [merry]: 'another key' })).toBe(`${notKnown}the signatures of ${sam}, ${merry} are with keys they do not publish now`)
    expect(line('another key', { [frodo]: 'another key', [merry]: 'not checked' })).toBe(`${notKnown}the closing by ${frodo} is with a key they do not publish now`)
    expect(line('another key', { [frodo]: 'another key', [merry]: 'another key' })).toBe(`${notKnown}the signature of ${merry} and the closing by ${frodo} are with keys they do not publish now`)
    expect(line('theirs', { [merry]: 'checking' })).toBe('Checking the signatures…')
  })

  it('says that you signed only when the signature is known to be yours', () => {
    const by = (is: string) => ({ ...all, signatures: { ...all.signatures, [sam]: is } })
    expect(lineFor(sam, by('checking'))).toEqual({ icon: 'schedule', title: 'Checking the signatures…' })
    expect(lineFor(sam, by('not checked'))).toEqual({ icon: 'schedule', title: 'Not every signature could be checked now' })
    expect(lineFor(merry, { ...all, signers: [frodo, sam] })).toMatchObject({ title: 'Everyone has signed' })
  })

  it('says to the organizer whom it waits for', () => {
    expect(lineFor(frodo)).toMatchObject({ title: 'You signed', text: 'Not in effect: 1 of 3 signed' })
    expect(lineFor(frodo, { signed: [] }, [], 'signed')).toEqual({ icon: 'checkCircle', title: 'Signed' })
    expect(lineFor(frodo, { signers: [sam, merry], signed: [] })).toMatchObject({ title: 'Waiting for 2 people' })
    expect(lineFor(frodo, {}, [], 'cancelled')).toMatchObject({ title: 'The contract is cancelled' })
  })

  it.each([['signed', 'Your signature'], ['declined', 'Your answer'], ['withdrawn', 'Your withdrawal']] as const)('says that the organizer has what was %s only when it has arrived, and else that it is on its way, or why it did not', (is, what) => {
    const text = (deliveries: Delivery[] | null, justDone?: typeof is) => whereItStands(contract, sam, standingOf(contract, sam, [answer(sam, is)]), justDone, deliveries ?? undefined)?.text ?? ''
    const isThere = /is told|is added/
    const gone = 'they do not have the app any more'
    expect(text([{ answer: is, to: {} }])).toMatch(isThere)
    expect(text([{ answer: is, to: { [frodo]: undefined } }])).toContain(`${what} is on its way to ${frodo}.`)
    expect(text([{ answer: is, to: { [frodo]: gone } }])).toContain(`${what} was not delivered to ${frodo}: ${gone}.`)
    expect(text(null), 'nothing is known yet').not.toMatch(/told|added|way/)
    expect(text(null, is)).toContain('on its way')
    for (const all of [[{ answer: is, to: { [frodo]: gone } }], null]) expect(text(all)).not.toMatch(isThere)
  })

  it('says that the others are told that the organizer withdrew only when they have the contract without that signature', () => {
    const text = (deliveries: Delivery[]) => lineFor(frodo, { signed: [sam] }, [answer(frodo, 'withdrawn')], undefined, deliveries)?.text
    expect(text([{ to: { [merry]: undefined } }])).toBe(`On its way to ${merry}. You can sign again.`)
    expect(text([])).toBe('You can sign again.')
  })

  it('says that everyone has signed only when nobody is missing', () => {
    const others = { signed: [sam, merry], signatures: { [sam]: 'theirs', [merry]: 'theirs' } }
    expect(lineFor(frodo, others), 'the organizer is to sign it').toBeUndefined()
    expect(lineFor(frodo, { ...others, notTrusted: 'why' })).toBeUndefined()
  })

  it('says to who withdrew, or has to sign again, or declined, that they can sign only when they can', () => {
    const cannot = { documentsMissing: true }
    for (const change of [cannot, { organizerDid: 'removed' }, { organizerDid: 'changed' }]) {
      expect(lineFor(sam, change, [answer(sam, 'withdrawn')])).toEqual({ icon: 'cancel', title: 'You withdrew your signature', text: `${frodo} is told.` })
      expect(lineFor(sam, { ...change, signed: [frodo, sam] }, [answer(sam, 'signed')], 'withdrawn'), 'a moment ago').toMatchObject({ text: `Your withdrawal is on its way to ${frodo}.` })
    }
    expect(lineFor(sam, cannot, [answer(sam, 'declined')])).toMatchObject({ title: 'You declined', text: `${frodo} is told.` })
    const isOld = { isAnswerOld: true, signed: [frodo], signatures: { [frodo]: 'theirs', [sam]: 'another key' } }
    expect(lineFor(sam, isOld, [answer(sam, 'signed')])).toMatchObject({ text: 'Sign again.' })
    expect(lineFor(sam, { ...isOld, ...cannot }, [answer(sam, 'signed')])?.text).toBeUndefined()
  })

  it('says to who withdrew that they can sign again', () => {
    const withdrew = { title: 'You withdrew your signature', text: `${frodo} is told. You can sign again.` }
    expect(lineFor(sam, { signed: [frodo, sam] }, [], 'withdrawn')).toMatchObject({ ...withdrew, text: `Your withdrawal is on its way to ${frodo}. You can sign again.` })
    expect(lineFor(sam, { signed: [frodo, sam] }, [answer(sam, 'withdrawn')])).toMatchObject(withdrew)
    expect(lineFor(frodo, { signed: [sam] }, [answer(frodo, 'withdrawn')])).toMatchObject({ ...withdrew, text: 'The others are told. You can sign again.' })
    // Until it is taken out of the contract, and that is sent
    expect(lineFor(frodo, { signed: [frodo, sam] }, [answer(frodo, 'withdrawn')])).toMatchObject({ ...withdrew, text: 'The others are still to be told.' })
  })

  it('says to who declined that they can still sign', () => {
    const declined = { title: 'You declined', text: `${frodo} is told. You can still sign.` }
    expect(lineFor(sam, {}, [], 'declined')).toMatchObject({ ...declined, text: `Your answer is on its way to ${frodo}. You can still sign.` })
    expect(lineFor(sam, {}, [answer(sam, 'declined')])).toMatchObject(declined)
  })
})
