import { describe, expect, it } from 'vitest'
import type { Answer } from '../files/answerFile'
import { standingOf } from './standing'
import { whereItStands } from './whereItStands'

const frodo = 'frodo.dotyou.cloud'
const sam = 'sam.dotyou.cloud'
const merry = 'merry.dotyou.cloud'
const contract = { uniqueId: 'a', from: frodo, signers: [frodo, sam, merry], signed: [frodo] }
const answer = (from: string, is: Answer['answer']): Answer => ({ fileId: 'f', created: 1, from, contractId: 'a', answer: is })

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

  it('says to who signed another one that this is not it', () => {
    const signed = { ...answer(sam, 'signed'), signature: { DataHash: 'of another' } }
    const line = { bad: true, title: 'The contract is not the one you signed', text: `${frodo} changed it since. You can answer it anew.` }
    expect(lineFor(sam, { dataHash: 'of this one' }, [signed])).toMatchObject(line)
    expect(lineFor(sam, { dataHash: 'of this one' }, [signed], 'signed'), 'who signed this one a moment ago').toMatchObject({ title: 'Signed' })
  })

  it('says why nobody can sign when a document is another', () => {
    expect(lineFor(sam, { documentsAnother: true })).toMatchObject({ bad: true, title: 'This cannot be signed' })
  })

  it('says to the organizer whom it waits for', () => {
    expect(lineFor(frodo)).toMatchObject({ title: 'You signed', text: 'It waits for 2 others.' })
    expect(lineFor(frodo, { signed: [] }, [], 'signed')).toMatchObject({ title: 'Signed', text: 'It waits for 2 others.' })
    expect(lineFor(frodo, { signers: [sam, merry], signed: [] })).toMatchObject({ title: 'Waiting for 2 people' })
    expect(lineFor(frodo, { signers: [frodo], signed: [frodo] })).toEqual({ icon: 'checkCircle', title: 'Signed' })
    expect(lineFor(frodo, {}, [], 'cancelled')).toMatchObject({ title: 'The contract is cancelled' })
  })

  it('says to who declined that they can still sign', () => {
    const declined = { title: 'You declined', text: `${frodo} is told. You can still sign.` }
    expect(lineFor(sam, {}, [], 'declined')).toMatchObject(declined)
    expect(lineFor(sam, {}, [answer(sam, 'declined')])).toMatchObject(declined)
  })
})
