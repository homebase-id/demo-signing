import { describe, expect, it } from 'vitest'
import { maxTextBytes, previewOf, textToShow } from './previewKind'

describe('how a document is shown', () => {
  it.each([
    ['contract.pdf', 'application/pdf', 'pdf'],
    ['scan', 'image/png', 'image'],
    ['scan.jpg', 'image/jpeg', 'image'],
    ['terms.txt', 'text/plain', 'text'],
    ['terms', 'Text/Plain; charset=utf-8', 'text'],
    // Its sender's browser did not know the type
    ['CONTRACT.PDF', '', 'pdf'],
    ['scan.jpeg', 'application/octet-stream', 'image'],
  ])('%s of the type %j is a %s', (name, type, kind) => {
    expect(previewOf({ name, type })?.kind).toBe(kind)
  })

  it.each([
    ['page.html', 'text/html'],
    ['drawing.svg', 'image/svg+xml'],
    ['drawing.svg', ''],
    ['page.html', ''],
    ['contract.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
    ['notes.md', 'text/markdown'],
    // The name does not speak against a type that is given
    ['page.txt', 'text/html'],
    ['pdf', ''],
    ['constructor', ''],
    ['a.constructor', 'constructor'],
  ])('%s of the type %j is not shown', (name, type) => {
    expect(previewOf({ name, type })).toBeUndefined()
  })

  it('never gives a type under which a page or an SVG would run', () => {
    expect(previewOf({ name: 'x.svg', type: 'image/png' })?.type).toBe('image/png')
    expect(previewOf({ name: 'x.html', type: 'text/plain' })?.type).toBe('text/plain;charset=utf-8')
  })
})

describe('a text that is shown', () => {
  it('is whole when it is small', () => {
    expect(textToShow(new TextEncoder().encode('Blåbær <b>ikke fet</b>'))).toEqual({ text: 'Blåbær <b>ikke fet</b>', cut: false })
  })

  it('is cut when it is large', () => {
    const { text, cut } = textToShow(new Uint8Array(maxTextBytes + 1).fill(65))
    expect([text.length, cut]).toEqual([maxTextBytes, true])
  })
})
