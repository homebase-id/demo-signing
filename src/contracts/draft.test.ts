import { describe, expect, it } from 'vitest'
import { sendToOf, type Picked } from '../connections/signers'
import { identity, merry, sam, storedContract } from '../files/testSupport'
import { deadlineOf } from './deadline'
import { contractOfDraft, draftInPlaceOf, whatIsDone, whyNotYet, type Draft } from './draft'

const ready = (odinId: string): Picked => ({ odinId, answer: { is: 'ready', publicKeyJwk: `the key of ${odinId}` } })
const now = Date.parse('2026-12-29T12:00:00Z')
const file = (name: string) => new File(['a'], name)

const draft = (change: Partial<Draft> = {}): Draft => ({
  title: ' A lease ',
  message: ' Please sign.\n',
  day: '2027-01-15',
  files: [file('lease.pdf')],
  organizerSigns: true,
  picked: [ready(sam), ready(merry)],
  ...change,
})
const problemOf = (change: Partial<Draft>) => whyNotYet(draft(change), identity, now)

describe('a contract that is written', () => {
  it('can go out with a title, a file and somebody who signs, all of them ready', () => {
    expect(problemOf({})).toBeUndefined()
    expect(problemOf({ message: '', day: '', picked: [] }), 'the organizer alone, with no message and no deadline').toBeUndefined()
    expect(problemOf({ organizerSigns: false }), 'the others alone').toBeUndefined()
  })

  it.each<[string, Partial<Draft>, string]>([
    ['without a title', { title: '  ' }, 'Give the contract a title.'],
    ['with a title over 100 characters', { title: 'a'.repeat(101) }, 'The title is longer than 100 characters.'],
    ['with a title that hides something', { title: 'A lease\u3164' }, 'The title holds characters that cannot be seen. Type it again.'],
    ['with a file whose name does', { files: [file('a\u200B')] }, 'The name of a holds characters that cannot be seen. Rename the file and choose it again.'],
    ['without a file', { files: [] }, 'Choose the files to sign.'],
    [
      'with two files of one name',
      { files: [file('a'), file('a')] },
      'Two of these files are named a. In one contract every file needs a name of its own.',
    ],
    ['with nobody who signs', { organizerSigns: false, picked: [] }, 'Say who signs.'],
    [
      'with 21 signers, the organizer among them',
      { picked: Array.from({ length: 20 }, (_, i) => ready(`s${i}.example.com`)) },
      'These are 21 signers. One contract takes 20 at most.',
    ],
    ['while somebody is still asked', { picked: [ready(sam), { odinId: merry }] }, 'One moment: asking whether everybody can be sent to…'],
    ['with a message over 1,000 characters', { message: 'a'.repeat(1001) }, 'The message is longer than 1000 characters.'],
    ['with a deadline in a year of five digits', { day: '20261-01-01' }, 'The deadline is too far away. Choose an earlier day.'],
    ['with a deadline that is over', { day: '2026-12-27' }, 'The deadline is over already. Choose a later day.'],
    [
      'with more text than the identity takes',
      {
        message: '你'.repeat(1000), // three bytes a letter
        files: Array.from({ length: 5 }, (_, i) => file(`${i}${'你'.repeat(250)}`)),
        picked: Array.from({ length: 19 }, (_, i) => ready(`somebody${i}.example.com`)),
      },
      'The title, the message and the names of the files are too long together. Make one of them shorter.',
    ],
  ])('cannot go out %s, and the line says so', (_, change, line) => {
    expect(problemOf(change)).toBe(line)
  })

  it.each(['no app', 'not to be sent to', 'not reached'] as const)('cannot go out with somebody on it whose answer is "%s"', (is) => {
    expect(problemOf({ picked: [ready(sam), { odinId: merry, answer: { is } }] })).toBe(
      'Remove merry.dotyou.cloud: only somebody who is ready can be on a contract.',
    )
  })

  it('takes 20 signers with the organizer, and the day that is today', () => {
    expect(problemOf({ picked: Array.from({ length: 19 }, (_, i) => ready(`s${i}.example.com`)), day: '2026-12-29' })).toBeUndefined()
  })
})

describe('what goes out', () => {
  it('has the organizer first among the signers, when they sign, and no spaces around the texts', () => {
    expect(contractOfDraft(draft(), identity)).toMatchObject({ title: 'A lease', message: 'Please sign.', signers: [identity, sam, merry] })
    expect(contractOfDraft(draft({ organizerSigns: false }), identity).signers).toEqual([sam, merry])
  })

  it('goes to everybody picked, each with the key of their own drive, and never to the organizer', () => {
    expect(sendToOf(draft().picked)).toEqual({ [sam]: `the key of ${sam}`, [merry]: `the key of ${merry}` })
  })

  it('is said on the button: signed and sent, only sent, or only stored', () => {
    expect(whatIsDone(draft())).toBe('Sign and send')
    expect(whatIsDone(draft({ organizerSigns: false }))).toBe('Send')
    expect(whatIsDone(draft({ picked: [] }))).toBe('Sign and store')
  })
})

describe('a contract in place of another', () => {
  const old = (change: Parameters<typeof storedContract>[0] = {}) =>
    storedContract({
      uniqueId: 'an-old-unique-id',
      title: 'A lease',
      message: 'Please sign.',
      deadline: deadlineOf('2027-01-15'),
      signers: [sam, identity, merry],
      signed: [sam],
      reminded: '2026-12-28T08:00:00Z',
      ...change,
    })

  it('begins as the old one, but for the files, and says which one it replaces; everybody is asked again', () => {
    expect(draftInPlaceOf(old(), identity)).toEqual({
      title: 'A lease',
      message: 'Please sign.',
      day: '2027-01-15',
      files: [],
      organizerSigns: true,
      picked: [{ odinId: sam }, { odinId: merry }],
      replaces: { id: 'an-old-unique-id', title: 'A lease' },
    })
    expect(draftInPlaceOf(old({ signers: [sam], deadline: undefined }), identity)).toMatchObject({ organizerSigns: false, picked: [{ odinId: sam }], day: '' })
  })

  it('goes out with that, once the files are chosen and everybody is ready', () => {
    const begun = draftInPlaceOf(old(), identity)
    expect(whyNotYet(begun, identity, now)).toBe('Choose the files to sign.')

    const written = { ...begun, files: [file('lease.pdf')], picked: [ready(sam), ready(merry)] }
    expect(whyNotYet(written, identity, now)).toBeUndefined()
    expect(contractOfDraft(written, identity)).toMatchObject({ signers: [identity, sam, merry], replaces: { id: 'an-old-unique-id', title: 'A lease' } })
  })

  it('needs a later deadline when that of the old one is over', () => {
    const begun = draftInPlaceOf(old({ deadline: deadlineOf('2026-12-01') }), identity)

    expect(whyNotYet({ ...begun, files: [file('a')], picked: [ready(sam)] }, identity, now)).toBe('The deadline is over already. Choose a later day.')
  })
})
