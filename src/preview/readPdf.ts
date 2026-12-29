import type { PDFDocumentProxy, PDFPageProxy, RenderTask } from 'pdfjs-dist'

// What a PDF holds beside what is on the screen when its pages are drawn. pdf.js leaves that out, and what it cannot read, and
// says so in the console at most

// A page with a part that cannot be read is no page, and not one without that part
export const strictly = { stopAtErrors: true, disableWorkerRendering: true } as const

export const layersOff = 'It has layers that are switched off.'
const filesInside = 'It has files attached inside.'
const anotherForm = 'It holds a form that only some programs show.'
const scripts = 'It holds scripts, which can change what it shows.'
const besideThePage = 'It has notes, drawings or hidden fields on top of its pages.'

export async function whatIsNotOnThePages(pdf: PDFDocumentProxy): Promise<string[]> {
  const intents = await Promise.all((['display', 'print'] as const).map((intent) => pdf.getOptionalContentConfig({ intent })))
  const { info } = (await pdf.getMetadata()) as { info: { IsXFAPresent?: boolean } }
  return [
    ...(intents.some((layers) => [...layers].some(([, layer]) => !layer.visible)) ? [layersOff] : []),
    ...((await pdf.getAttachments())?.size ? [filesInside] : []),
    ...(info.IsXFAPresent ? [anotherForm] : []),
    ...((await pdf.hasJSActions()) ? [scripts] : []),
  ]
}

const flag = { invisible: 1, hidden: 2, print: 4, noView: 32, toggles: 256 }
interface Annotation {
  subtype?: string
  annotationFlags: number
  hasAppearance?: boolean
  fieldValue?: unknown
}

// A link, which draws nothing, and a field that is on the screen and in print, with its value drawn
function isOnThePage({ subtype, annotationFlags: flags, hasAppearance, fieldValue }: Annotation): boolean {
  if (flags & (flag.invisible | flag.hidden | flag.noView | flag.toggles)) return false
  if (subtype === 'Link') return true
  const isEmpty = !fieldValue || (Array.isArray(fieldValue) && !fieldValue.length)
  return subtype === 'Widget' && !!(flags & flag.print) && (!!hasAppearance || isEmpty)
}

export async function whatHangsOn(page: PDFPageProxy): Promise<string[]> {
  const all: Annotation[] = await page.getAnnotations({ intent: 'any' })
  return [...(all.every(isOnThePage) ? [] : [besideThePage]), ...((await page.getJSActions()) ? [scripts] : [])]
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
