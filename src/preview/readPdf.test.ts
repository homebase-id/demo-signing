import type { PDFDocumentProxy } from 'pdfjs-dist'
import { describe, expect, it, vi } from 'vitest'
import { paint, whatHangsOn, whatIsNotOnThePages } from './readPdf'
import { hiddenTerm, onePage, openedPdf } from './testSupport'

const paints = async (pdf: PDFDocumentProxy) => {
  const page = await pdf.getPage(1)
  const { canvas } = (pdf.canvasFactory as { create: (width: number, height: number) => { canvas: HTMLCanvasElement } }).create(200, 200)
  const onHidden = vi.fn()
  await (await paint(pdf, page, { canvas, viewport: page.getViewport({ scale: 1 }) }, onHidden)).done
  return onHidden
}
const leftOut = async (pdf: PDFDocumentProxy) => [...(await whatIsNotOnThePages(pdf)), ...(await whatHangsOn(await pdf.getPage(1)))]
const layers = (config: string) => `/OCProperties << /OCGs [6 0 R] /D << ${config} >> >>`
const layer = '<< /Type /OCG /Name (More) >>'
const inLayer = `/OC /More BDC ${hiddenTerm} EMC`

describe('a PDF', () => {
  it('that is all on its pages is painted, and nothing is said to be left out', async () => {
    const pdf = await openedPdf(onePage({}))

    expect(await leftOut(pdf)).toEqual([])
    expect(await paints(pdf)).not.toHaveBeenCalled()
  })

  it('with layers that are all shown is one like that', async () => {
    const pdf = await openedPdf(onePage({ catalog: layers(''), resources: '/Properties << /More 6 0 R >>', draws: inLayer, more: [layer] }))

    expect(await leftOut(pdf)).toEqual([])
    expect(await paints(pdf)).not.toHaveBeenCalled()
  })

  it('with a term on a layer that is switched off says so', async () => {
    const pdf = await openedPdf(onePage({ catalog: layers('/OFF [6 0 R]'), resources: '/Properties << /More 6 0 R >>', draws: inLayer, more: [layer] }))

    expect(await leftOut(pdf)).toEqual(['It has layers that are switched off.'])
  })

  it('with a term that hides itself while every layer is on says so where it is painted', async () => {
    const hides = '<< /Type /OCMD /OCGs [6 0 R] /P /AllOff >>'
    const pdf = await openedPdf(onePage({ catalog: layers(''), resources: '/Properties << /More 7 0 R >>', draws: inLayer, more: [layer, hides] }))

    expect(await leftOut(pdf)).toEqual([])
    expect(await paints(pdf)).toHaveBeenCalled()
  })

  const file = [{ dict: '/Type /EmbeddedFile', stream: 'Sam also gives up his garden.' }, '<< /Type /Filespec /F (more.txt) /EF << /F 6 0 R >> >>']
  it.each([
    ['in the whole', { catalog: '/Names << /EmbeddedFiles << /Names [(more.txt) 7 0 R] >> >>', more: file }],
    ['on a page', { page: '/Annots [8 0 R]', more: [...file, '<< /Type /Annot /Subtype /FileAttachment /Rect [0 0 20 20] /FS 7 0 R >>'] }],
  ])('with a file attached inside says so: one %s', async (_, made) => {
    expect(await leftOut(await openedPdf(onePage(made)))).toEqual(['It has files attached inside.'])
  })
})

describe('a page with a part that cannot be read', () => {
  const picture = { dict: '/Type /XObject /Subtype /Image /Width 9 /Height 9 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode', stream: 'no JPEG' }
  it.each([
    ['something it draws is not there', { draws: '/Terms Do' }],
    ['it holds something of a kind nobody knows', { resources: '/XObject << /Terms 6 0 R >>', draws: '/Terms Do', more: [{ dict: '/Type /XObject /Subtype /Terms', stream: '' }] }],
    ['a picture in it cannot be decoded', { resources: '/XObject << /Terms 6 0 R >>', draws: '100 0 0 100 0 0 cm /Terms Do', more: [picture] }],
    ['the font of a line is not there', { draws: hiddenTerm.replace('/F1', '/F9') }],
  ])('is not painted without it, it fails: %s', async (_, made) => {
    await expect(paints(await openedPdf(onePage(made)))).rejects.toThrow()
  })
})
