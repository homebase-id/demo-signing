import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { DocumentView, type ShownFile } from './DocumentView'
import { maxShownBytes } from './previewKind'

const lease: ShownFile = { key: 'a', name: 'lease.pdf', size: 1025, read: async () => new Blob() }
const drawn = (change: Partial<ShownFile>) =>
  renderToStaticMarkup(createElement(DocumentView, { file: { ...lease, ...change }, failedInWords: () => undefined, asked: { times: 0 }, note: () => expect.unreachable() }, 'Download'))

describe('a document on the screen', () => {
  it('that is not the one the contract names is not shown, and not to be downloaded', () => {
    const page = drawn({ isAnother: true })

    expect(page).toContain('What came is not the document the contract names')
    expect(page).not.toContain('Download')
  })

  it('that is not there says why', () => {
    expect(drawn({ read: undefined, missing: 'It was rejected before, and its documents were removed.' })).toContain('It was rejected before, and its documents were removed.')
  })

  it.each<[string, Partial<ShownFile>]>([
    ['whose name has no preview', { name: 'lease.zip' }],
    ['that is too large', { size: maxShownBytes + 1 }],
  ])('%s has to be read outside the app, and can be downloaded', (_, change) => {
    expect(drawn(change)).toMatch(/Download it and read it outside this app\..*Download/)
  })
})
