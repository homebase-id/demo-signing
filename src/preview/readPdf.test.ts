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
const besideThePage = 'It has notes, drawings or hidden fields on top of its pages.'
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

  it('with a layer that is on the screen and not in print says so', async () => {
    const notInPrint = '<< /Type /OCG /Name (More) /Usage << /Print << /PrintState /OFF >> >> >>'
    const pdf = await openedPdf(onePage({ catalog: layers(''), resources: '/Properties << /More 6 0 R >>', draws: inLayer, more: [notInPrint] }))

    expect(await leftOut(pdf)).toEqual(['It has layers that are switched off.'])
  })

  const file = [{ dict: '/Type /EmbeddedFile', stream: 'Sam also gives up his garden.' }, '<< /Type /Filespec /F (more.txt) /EF << /F 6 0 R >> >>']
  it.each([
    ['in the whole', { catalog: '/Names << /EmbeddedFiles << /Names [(more.txt) 7 0 R] >> >>', more: file }],
    ['on a page', { page: '/Annots [8 0 R]', more: [...file, '<< /Type /Annot /Subtype /FileAttachment /Rect [0 0 20 20] /FS 7 0 R >>'] }],
  ])('with a file attached inside says so: one %s', async (_, made) => {
    expect(await leftOut(await openedPdf(onePage(made)))).toEqual([_ === 'on a page' ? besideThePage : 'It has files attached inside.'])
  })

  // What hangs on a page: only a link and a field that everybody sees is drawn as it is
  const drawnAs = (stream: string) => ({ dict: '/Type /XObject /Subtype /Form /BBox [0 0 100 20] /Resources << /Font << /F1 5 0 R >> >>', stream })
  const fields = (field: string, more: Parameters<typeof onePage>[0]['more'] = []) => ({ catalog: '/AcroForm << /Fields [6 0 R] >>', page: '/Annots [6 0 R]', more: [`<< /Type /Annot /Rect [0 0 100 20] ${field} >>`, ...more] })
  const amount = '/Subtype /Widget /FT /Tx /T (rent) /V (1000)'
  it.each([
    ['a link, as Word and a browser write it', fields('/Subtype /Link /F 4 /A << /S /URI /URI (https://homebase.id) >>')],
    ['a link, as LibreOffice and LaTeX write it', fields('/Subtype /Link /Dest [3 0 R /Fit]')],
    ['a field with its value drawn', fields(`${amount} /F 4 /AP << /N 7 0 R >>`, [drawnAs('BT /F1 12 Tf 2 5 Td (1000) Tj ET')])],
    ['an empty field', fields('/Subtype /Widget /FT /Tx /T (rent) /F 4')],
  ])('is all on its pages with %s', async (_, made) => {
    const pdf = await openedPdf(onePage(made))

    expect(await leftOut(pdf)).toEqual([])
    expect(await paints(pdf)).not.toHaveBeenCalled()
  })

  it.each([
    ['a note', '/Subtype /Text /F 4 /Contents (Sam also gives up his garden.)'],
    ['a text on top of the page', '/Subtype /FreeText /F 4 /Contents (Sam pays twice.)'],
    ['a stamp', '/Subtype /Stamp /F 4'],
    ['something of a kind nobody knows', '/Subtype /Terms /F 4'],
    ['something of no kind', '/F 4'],
    ['a link that is hidden', '/Subtype /Link /F 2'],
    ['a field that is hidden', `${amount} /F 6 /AP << /N 7 0 R >>`],
    ['a field that is only in print', `${amount} /F 36 /AP << /N 7 0 R >>`],
    ['a field that is not in print', `${amount} /F 0 /AP << /N 7 0 R >>`],
    ['a field that shows itself under the mouse', `${amount} /F 292 /AP << /N 7 0 R >>`],
    ['a field whose value is not drawn', `${amount} /F 4`],
  ])('says that something is on top of its pages with %s', async (_, hangs) => {
    const pdf = await openedPdf(onePage(fields(hangs, [drawnAs('BT /F1 12 Tf 2 5 Td (1000) Tj ET')])))

    expect(await leftOut(pdf)).toEqual([besideThePage])
  })

  it.each([
    ['a form that only some programs show', { catalog: '/AcroForm << /Fields [] /XFA 6 0 R >>', more: [{ dict: '', stream: '<xdp:xdp/>' }] }, 'It holds a form that only some programs show.'],
    ['a script', { catalog: '/OpenAction << /S /JavaScript /JS (this.getField("rent").value = 9999) >>' }, 'It holds scripts, which can change what it shows.'],
    ['a script on a page', { page: '/AA << /O << /S /JavaScript /JS (app.alert(1)) >> >>' }, 'It holds scripts, which can change what it shows.'],
  ])('with %s says so', async (_, made, why) => {
    expect(await leftOut(await openedPdf(onePage(made)))).toEqual([why])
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
