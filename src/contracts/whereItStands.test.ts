import { describe, expect, it } from 'vitest'
import type { SignedEnvelope } from '../envelope'
import type { Answer } from '../files/answerFile'
import { standingOf } from './standing'
import { whereItStands } from './whereItStands'

const frodo = 'frodo.dotyou.cloud'
const sam = 'sam.dotyou.cloud'
const merry = 'merry.dotyou.cloud'
const contract = { uniqueId: 'a', from: frodo, signers: [frodo, sam, merry], signed: [frodo] }
const answer = (from: string, is: Answer['answer']): Answer => ({ fileId: 'f', created: 1, from, contractId: 'a', answer: is, ...(is === 'signed' && { signed: { Envelope: { AdditionalInfo: { organizer: frodo } }, Signatures: [] } as unknown as SignedEnvelope }) })

const lineFor = (reader: string, change: object = {}, answers: Answer[] = [], justDone?: Parameters<typeof whereItStands>[3]) => {
  const known = { ...contract, ...change }
  return whereItStands(known, reader, standingOf(known, reader, answers), justDone)
}

describe('the line beside the buttons', () => {
  it('is none for who is asked to sign, or when the contract is cancelled', () => {
    expect(lineFor(sam)).toBeUndefined()
    expect(lineFor(frodo, { signed: [] })).toBeUndefined()
    expect(lineFor(sam, { cancelled: { time: '2026-12-31T10:00:00Z', message: '' } })).toBeUndefined()
  })

  it('says what happens next to who signed, at once and later', () => {
    const signed = { icon: 'checkCircle', title: 'Signed', text: `Your signature is added to the contract when ${frodo} opens this app.` }
    expect(lineFor(sam, {}, [], 'signed')).toEqual(signed)
    expect(lineFor(sam, {}, [answer(sam, 'signed')])).toEqual(signed)
    const opened = (...by: string[]) => ({ signed: by, signatures: Object.fromEntries(by.map((one) => [one, 'theirs'])) })
    expect(lineFor(sam, opened(frodo, sam))).toMatchObject({ title: 'You signed', text: 'It waits for 1 other.' })
    expect(lineFor(sam, opened(frodo, sam, merry))).toMatchObject({ title: 'Signed by everybody' })
  })

  it('waits for nobody when the organizer removed or changed it after you signed', () => {
    const signed = { signed: [frodo, sam], signatures: { [frodo]: 'theirs', [sam]: 'theirs' } }
    for (const organizerDid of ['removed', 'changed']) expect(lineFor(sam, { ...signed, organizerDid }), organizerDid).toEqual({ icon: 'checkCircle', title: 'You signed' })
    expect(lineFor(sam, { ...signed, signers: [frodo, sam], organizerDid: 'removed' })).toMatchObject({ title: 'Signed by everybody' })
  })

  it('says that everybody signed also when the organizer says beside it that it is cancelled', () => {
    const signatures = { [frodo]: 'theirs', [sam]: 'theirs', [merry]: 'theirs' }
    expect(lineFor(sam, { signed: [frodo, sam, merry], signatures, cancelled: { time: '2026-12-31T10:00:00Z', message: '' } })).toMatchObject({ title: 'Signed by everybody' })
  })

  it('says that everybody signed, or that you did, only when the signatures are known to be theirs', () => {
    const by = (is: string) => ({ signatures: { [frodo]: 'theirs', [sam]: is, [merry]: 'theirs' } })
    const all = { signed: [frodo, sam, merry] }
    expect(lineFor(sam, { ...all, ...by('checking') })).toEqual({ icon: 'schedule', title: 'Checking the signatures…' })
    expect(lineFor(sam, { ...all, ...by('not checked') })).toEqual({ icon: 'schedule', title: 'Not every signature could be checked now' })
    expect(lineFor(sam, { ...all, ...by('theirs') })).toMatchObject({ title: 'Signed by everybody' })
    expect(lineFor(sam, { signed: [frodo, sam], ...by('checking') })).toMatchObject({ title: 'Checking the signatures…' })
    expect(lineFor(sam, { signed: [frodo, sam], ...by('theirs') })).toMatchObject({ title: 'You signed' })
  })

  it('says to the organizer whom it waits for', () => {
    expect(lineFor(frodo)).toMatchObject({ title: 'You signed', text: 'It waits for 2 others.' })
    expect(lineFor(frodo, { signed: [] }, [], 'signed')).toMatchObject({ title: 'Signed', text: 'It waits for 2 others.' })
    expect(lineFor(frodo, { signers: [sam, merry], signed: [] })).toMatchObject({ title: 'Waiting for 2 people' })
    expect(lineFor(frodo, { signers: [frodo], signed: [frodo] })).toEqual({ icon: 'checkCircle', title: 'Signed' })
    expect(lineFor(frodo, {}, [], 'cancelled')).toMatchObject({ title: 'The contract is cancelled' })
  })

  it('says to who withdrew that they can sign again', () => {
    const withdrew = { title: 'You withdrew your signature', text: `${frodo} is told. You can sign again.` }
    expect(lineFor(sam, { signed: [frodo, sam] }, [], 'withdrawn')).toMatchObject(withdrew)
    expect(lineFor(sam, { signed: [frodo, sam] }, [answer(sam, 'withdrawn')])).toMatchObject(withdrew)
    expect(lineFor(frodo, { signed: [sam] }, [answer(frodo, 'withdrawn')])).toMatchObject({ ...withdrew, text: 'The others are told. You can sign again.' })
  })

  it('says to who declined that they can still sign', () => {
    const declined = { title: 'You declined', text: `${frodo} is told. You can still sign.` }
    expect(lineFor(sam, {}, [], 'declined')).toMatchObject(declined)
    expect(lineFor(sam, {}, [answer(sam, 'declined')])).toMatchObject(declined)
  })
})
