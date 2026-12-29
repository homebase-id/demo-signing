import { describe, expect, it } from 'vitest'
import { inLines, initials, oneLine, shownName } from './name'

const sam = 'sam.dotyou.cloud'

describe('the name somebody gives themselves', () => {
  it('is shown as it is', () => {
    expect(shownName('  Samwise   Gamgee ', sam)).toBe('Samwise Gamgee')
  })

  it.each([undefined, null, 12, {}, '', '   ', 'SAM.dotyou.cloud'])('is no name when it is %j', (given) => {
    expect(shownName(given, sam)).toBeUndefined()
  })

  it('holds nothing that turns or breaks the text around it', () => {
    expect(shownName('eman‮⁦\nSam', sam)).toBe('eman Sam')
  })

  // Sam sends a contract, and would be read as Frodo
  it.each([
    'frodo.dotyou.cloud',
    'Frodo Baggins (frodo.dotyou.cloud)',
    'FRODO.dotyou.cloud',
    'frodo.dotyou.cloud, for sam.dotyou.cloud',
    'x_sam.dotyou.cloud',
    'https://frodo.dotyou.cloud/',
    'frodo．dotyou．cloud',
    'frodo。dotyou。cloud',
    'frodo\u200B.dotyou\u00AD.cloud',
    'frоdo.dotyou.cloud', // a Cyrillic letter in it
    `${'Sam '.repeat(20)}frodo.dotyou.cloud`,
  ])('is none when it holds another domain name than their own: %s', (given) => {
    expect(shownName(given, sam)).toBeUndefined()
  })

  it.each(['Sam (sam.dotyou.cloud)', 'J.R.R. Tolkien', 'Dr. Gamgee', 'Sam 2.0', 'Sam G.', 'Sam...'])('is shown when it only has dots, or names their own: %s', (given) => {
    expect(shownName(given, sam)).toBe(given)
  })

  it('is cut when it is long, and not inside a letter', () => {
    expect(shownName('🥔'.repeat(80), sam)).toBe(`${'🥔'.repeat(60)}…`)
  })
})

describe('a title, or what a file is called, as somebody else wrote it', () => {
  it.each([
    ['Lease \u202Efdp.exe', 'Lease fdp.exe'],
    ['a\u061C\u200E\u200F\u202A\u202B\u202C\u202D\u2066\u2067\u2068\u2069b', 'ab'],
    ['Lease\n\n\tof\u0000 the garden\u0085', 'Lease of  the garden '],
    ['Leiekontrakt – blåbær 🥔', 'Leiekontrakt – blåbær 🥔'],
  ])('%j is shown as %j', (given, shown) => {
    expect(oneLine(given)).toBe(shown)
  })

  it('keeps its lines when it is a message, and nothing else that turns or breaks it', () => {
    expect(inLines('Hi Sam,\r\nplease\u202E sign.\r\n\n\tFrodo\u0007')).toBe('Hi Sam,\nplease sign.\n\n Frodo ')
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
