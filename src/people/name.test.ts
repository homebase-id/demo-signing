import { describe, expect, it } from 'vitest'
import { initials, shownName } from './name'

const sam = 'sam.dotyou.cloud'

describe('the name somebody gives themselves', () => {
  it('is shown as it is', () => {
    expect(shownName('  Samwise   Gamgee ', sam)).toBe('Samwise Gamgee')
  })

  it.each([undefined, null, 12, {}, '', '   ', 'SAM.dotyou.cloud'])('is no name when it is %j', (given) => {
    expect(shownName(given, sam)).toBeUndefined()
  })

  it('holds nothing that turns or breaks the text around it', () => {
    expect(shownName('moc.eman‮⁦\nSam', sam)).toBe('moc.eman Sam')
  })

  it('is cut when it is long, and not inside a letter', () => {
    expect(shownName('🥔'.repeat(80), sam)).toBe(`${'🥔'.repeat(60)}…`)
  })
})

describe('initials', () => {
  it.each([
    ['Samwise Gamgee', 'SG'],
    ['Peregrin "Pippin" Took', 'PT'],
    ['frodo.dotyou.cloud', 'F'],
    ['🥔 Farmer', '🥔F'],
    ['', ''],
  ])('of %j are %j', (name, letters) => {
    expect(initials(name)).toBe(letters)
  })
})
