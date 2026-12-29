import type { PDFDocumentProxy, PDFPageProxy, RenderTask } from 'pdfjs-dist'

// What a PDF holds that is not on the screen when its pages are drawn. pdf.js leaves out what it cannot read, or is told not to
// show, and says so in the console only: here all of it comes out, so that nobody signs what they were not shown

// A page with a part that cannot be read is no page, and not one without that part
export const strictly = { stopAtErrors: true, disableWorkerRendering: true } as const

export const layersOff = 'It has layers that are switched off.'
const filesInside = 'It has files attached inside.'

// Of the whole, before any page is drawn
export async function whatIsNotOnThePages(pdf: PDFDocumentProxy): Promise<string[]> {
  const layers = [...(await pdf.getOptionalContentConfig())]
  return [...(layers.some(([, layer]) => !layer.visible) ? [layersOff] : []), ...((await pdf.getAttachments())?.size ? [filesInside] : [])]
}

// A file can hang on a page too, as a paper clip
export async function whatHangsOn(page: PDFPageProxy): Promise<string[]> {
  return (await page.getAnnotations()).some(({ subtype }) => subtype === 'FileAttachment') ? [filesInside] : []
}

export interface Painting {
  task: RenderTask
  done: Promise<void> // fails when a part of the page could not be drawn
}

// pdf.js draws a page up to the part that cannot be read, and calls that done: only the last piece of what there is to draw,
// which then never comes, tells it from a whole one. A method of its own is listened to, as nothing else says; were it gone
// after an update, no page would count as whole
const wholePages = new WeakSet<PDFPageProxy>()
const listenedTo = new WeakSet<PDFPageProxy>()
function listenTo(page: PDFPageProxy) {
  if (listenedTo.has(page)) return
  listenedTo.add(page)
  const inside = page as unknown as { _renderPageChunk?: (piece: { lastChunk: boolean }, ...more: unknown[]) => void }
  const take = inside._renderPageChunk
  inside._renderPageChunk = (piece, ...more) => {
    if (piece.lastChunk) wholePages.add(page)
    take?.call(page, piece, ...more)
  }
}

// A part can hide itself with every layer switched on, by a rule of its own: that comes out only where it is drawn
export async function paint(
  pdf: PDFDocumentProxy,
  page: PDFPageProxy,
  drawOn: Omit<Parameters<PDFPageProxy['render']>[0], 'optionalContentConfigPromise'>,
  onHidden: () => void,
): Promise<Painting> {
  const layers = await pdf.getOptionalContentConfig()
  const isVisible = layers.isVisible.bind(layers)
  layers.isVisible = (group: unknown) => {
    const is = isVisible(group)
    if (!is) onHidden()
    return is
  }
  listenTo(page)
  const task = page.render({ ...drawOn, optionalContentConfigPromise: Promise.resolve(layers) })
  const done = task.promise.then(() => {
    if (!wholePages.has(page)) throw new Error('A part of it could not be read')
    // A picture that cannot be decoded is there as nothing, and a font as the text of its error: both are passed over in silence
    const [bad] = [...objectsOf(page.objs), ...objectsOf(page.commonObjs)].find(([, one]) => one === null || typeof one === 'string') ?? []
    if (bad) throw new Error(`${bad} could not be read`)
  })
  return { task, done }
}

const objectsOf = (objects: unknown) => objects as Iterable<[string, unknown]>
