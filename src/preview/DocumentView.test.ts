import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { DocumentView, type ShownFile } from './DocumentView'

const lease: ShownFile = { key: 'a', name: 'lease.pdf', size: 1025, type: 'application/pdf', read: async () => new Blob() }
const drawn = (change: Partial<ShownFile>) =>
  renderToStaticMarkup(createElement(DocumentView, { file: { ...lease, ...change }, failedInWords: () => undefined }, 'Download'))

describe('a document on the screen', () => {
  it('that is not the one the contract names is not shown, and not to be downloaded', () => {
    const page = drawn({ isAnother: true })

    expect(page).toContain('This is not the document the contract names')
    expect(page).not.toContain('Download')
    expect(drawn({ type: 'application/zip' }), 'as one that only has no preview is').toContain('Download')
  })
})
