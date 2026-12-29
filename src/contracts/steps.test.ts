import { describe, expect, it } from 'vitest'
import { maxFiles } from '../files/chosenFiles'
import type { Draft } from './draft'
import { isFilledIn, nothingYet, stepAfter, stepBefore, steps, whyNotOn } from './steps'

const frodo = 'frodo.dotyou.cloud'
const ready = { is: 'ready', publicKeyJwk: '{}' } as const
const file = (name: string) => new File(['x'], name)
const whole: Draft = {
  title: 'The sale of a boat',
  message: 'Please sign.',
  day: '2027-01-31',
  files: [file('contract.pdf')],
  organizerSigns: true,
  picked: [{ odinId: 'sam.dotyou.cloud', answer: ready }],
}
const now = Date.parse('2026-12-29T12:00:00Z')

describe('the steps of a new contract', () => {
  it('come one after the other', () => {
    expect(steps.map(stepAfter)).toEqual(['people', 'message', 'review', undefined])
    expect(steps.map(stepBefore)).toEqual([undefined, 'documents', 'people', 'message'])
  })

  it('let a whole contract through', () => {
    expect(steps.map((step) => whyNotOn(step, whole, frodo, now))).toEqual([undefined, undefined, undefined, undefined])
  })

  it('ask only for what is filled in there', () => {
    expect(whyNotOn('documents', nothingYet, frodo)).toBe('Give the contract a title.')
    expect(whyNotOn('documents', { ...nothingYet, title: 'A boat' }, frodo)).toBe('Choose the files to sign.')
    expect(whyNotOn('documents', { ...nothingYet, title: 'A boat', files: whole.files }, frodo)).toBeUndefined()
    expect(whyNotOn('people', { ...nothingYet, organizerSigns: false }, frodo)).toBe('Say who signs.')
    expect(whyNotOn('people', nothingYet, frodo)).toBeUndefined()
    expect(whyNotOn('message', nothingYet, frodo)).toBeUndefined()
    expect(whyNotOn('review', nothingYet, frodo)).toBe('Give the contract a title.')
  })

  it('do not go on with what cannot be sent', () => {
    const many = Array.from({ length: maxFiles + 1 }, (_, i) => file(`${i}.pdf`))
    expect(whyNotOn('documents', { ...whole, files: many }, frodo)).toContain(`These are ${maxFiles + 1} files`)
    expect(whyNotOn('people', { ...whole, picked: [{ odinId: 'sam.dotyou.cloud' }] }, frodo)).toContain('One moment')
    expect(whyNotOn('people', { ...whole, picked: [{ odinId: 'sam.dotyou.cloud', answer: { is: 'no app' } }] }, frodo)).toContain('Remove sam.dotyou.cloud')
    expect(whyNotOn('message', { ...whole, day: '2026-12-28' }, frodo, now)).toContain('The deadline is over already')
  })
})

describe('whether something is lost by leaving', () => {
  it('is not, when nothing was filled in', () => {
    expect(isFilledIn(nothingYet, nothingYet)).toBe(false)
    const inPlaceOf = { ...whole, files: [], picked: [{ odinId: 'sam.dotyou.cloud' }] }
    expect(isFilledIn({ ...inPlaceOf, picked: whole.picked }, inPlaceOf)).toBe(false) // asked since, by the app
  })

  it.each<Partial<Draft>>([{ title: 'A' }, { message: 'Hi' }, { day: '2027-01-31' }, { files: whole.files }, { organizerSigns: false }, { picked: whole.picked }])(
    'is, with %o',
    (change) => {
      expect(isFilledIn({ ...nothingYet, ...change }, nothingYet)).toBe(true)
    },
  )
})
