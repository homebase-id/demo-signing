import type { PDFDocumentLoadingTask, PDFDocumentProxy, RenderTask } from 'pdfjs-dist'
import { watchEnd } from './watchEnd'

// WebDrop's PDF view (odin-js, packages/apps/web-drop-app/src/preview/render-pdf.ts): each page is painted on a canvas at
// the pixel width it is shown at, so it is sharp at every zoom. What differs: only the pages near the screen are painted, as
// Chat's own viewer does, since a phone's browser leaves canvases blank when there are too many; a zoom keeps the reader's
// place; the page count is Chat's pill at the bottom; and the browser's menu is left alone

const maxPages = 100
const zooms = [1, 1.25, 1.5, 2, 3]
// Caps one page's bitmap, so a 300% zoom on a wide screen cannot eat hundreds of megabytes. A canvas that is larger than
// the browser takes, by its height or its pixels, stays blank and says nothing: Safari draws 16 million at most
const maxBitmapWidth = 3000
const maxBitmapHeight = 16_384
const maxBitmapPixels = 16_000_000

// How many pixels for one of the page's points: for the width wanted, as far as the caps go. None when nobody could read the
// page at the most there is, by its text (half a pixel for a point) and by its size (a strip of less than 600 pixels)
export function scaleOf({ width, height }: { width: number; height: number }, wantedWidth: number): number | undefined {
  const most = Math.min(maxBitmapWidth / width, maxBitmapHeight / height, Math.sqrt(maxBitmapPixels / (width * height)))
  if (!(most >= 0.5) && !(most * Math.min(width, height) >= 600)) return undefined
  return Math.min(most, wantedWidth / width)
}

function h<Tag extends keyof HTMLElementTagNameMap>(tag: Tag, className: string, text?: string): HTMLElementTagNameMap[Tag] {
  const node = document.createElement(tag)
  node.className = className
  if (text !== undefined) node.textContent = text
  return node
}

function toolButton(text: string, label: string, onClick: () => void): HTMLButtonElement {
  const button = h('button', 'preview-tool', text)
  button.type = 'button'
  button.setAttribute('aria-label', label)
  button.title = label
  button.addEventListener('click', onClick)
  return button
}

type Fit = 'width' | 'page'

function toolbar(view: HTMLElement, scroller: HTMLElement): HTMLElement {
  // Wide screens open on a whole page; phones on the page width, where text is still readable
  let fit: Fit = window.matchMedia('(min-width: 840px)').matches ? 'page' : 'width'
  let step = 0

  const level = h('span', 'preview-zoom-level')
  level.setAttribute('aria-live', 'polite')
  const zoomOut = toolButton('−', 'Zoom out', () => apply(fit, step - 1))
  const zoomIn = toolButton('+', 'Zoom in', () => apply(fit, step + 1))
  const fitWidth = toolButton('Width', 'Fit page width', () => apply('width', 0))
  const fitPage = toolButton('Page', 'Fit whole page', () => apply('page', 0))

  const apply = (toFit: Fit, toStep: number) => {
    fit = toFit
    step = Math.min(zooms.length - 1, Math.max(0, toStep))
    // The reader stays where they are, however tall the pages become
    const read = scroller.scrollTop / scroller.scrollHeight
    view.classList.toggle('fit-page', fit === 'page')
    view.style.setProperty('--zoom', String(zooms[step]))
    if (read > 0) scroller.scrollTop = read * scroller.scrollHeight
    level.textContent = `${zooms[step] * 100}%`
    zoomOut.disabled = step === 0
    zoomIn.disabled = step === zooms.length - 1
    fitWidth.setAttribute('aria-pressed', String(fit === 'width'))
    fitPage.setAttribute('aria-pressed', String(fit === 'page'))
  }
  apply(fit, 0)

  const zoom = h('div', 'preview-segmented')
  zoom.append(zoomOut, level, zoomIn)
  const fits = h('div', 'preview-segmented')
  fits.append(fitWidth, fitPage)
  const tools = h('div', 'preview-tools')
  tools.setAttribute('role', 'toolbar')
  tools.setAttribute('aria-label', 'PDF view')
  tools.append(zoom, fits)
  return tools
}

export interface PdfView {
  done: Promise<void> // the pages are there; fails when this is no PDF that can be shown
  close: () => void
}

// What the reader has seen of it
export interface Seen {
  onEnd: () => void // the last page was painted, and its end in sight
  onNotWhole: () => void // not all pages can be shown
}

// Takes the bytes over: pdf.js hands them to its worker
export function renderPdf(host: HTMLElement, bytes: Uint8Array, name: string, { onEnd, onNotWhole }: Seen): PdfView {
  let task: PDFDocumentLoadingTask | undefined
  let closed = false
  const watching: { disconnect: () => void }[] = []

  const show = async () => {
    const pdfjs = await import('pdfjs-dist')
    pdfjs.GlobalWorkerOptions.workerSrc = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default
    if (closed) return
    // Beside its worker, pdf.js needs these for a scan (JBIG2, JPEG 2000), and for a font the PDF names and does not hold:
    // without them the page stays blank there. The app serves them itself: vite.config.ts
    const served = `${import.meta.env.BASE_URL}pdfjs/`
    task = pdfjs.getDocument({
      data: bytes,
      wasmUrl: `${served}wasm/`,
      cMapUrl: `${served}cmaps/`,
      standardFontDataUrl: `${served}standard_fonts/`,
      disableWorkerRendering: true,
    })
    const pdf = await task.promise
    if (!closed) await pages(pdf)
  }

  const pages = async (pdf: PDFDocumentProxy) => {
    const view = h('div', 'preview-pdf')
    const scroller = h('div', 'preview-pdf-pages')
    scroller.tabIndex = 0 // the keyboard scrolls what has the focus
    scroller.setAttribute('role', 'region')
    scroller.setAttribute('aria-label', `The pages of ${name}`)
    const pill = h('div', 'preview-pill')
    pill.hidden = pdf.numPages < 2
    view.append(toolbar(view, scroller), scroller, pill)

    const count = Math.min(pdf.numPages, maxPages)
    const canvases: HTMLCanvasElement[] = []
    const sizes = new Map<HTMLCanvasElement, { width: number; height: number }>()
    for (let n = 1; n <= count; n++) {
      const { width, height } = (await pdf.getPage(n)).getViewport({ scale: 1 })
      if (closed) return
      const canvas = h('canvas', 'preview-pdf-page')
      canvas.setAttribute('role', 'img')
      canvas.setAttribute('aria-label', `${name}, page ${n} of ${pdf.numPages}`)
      canvas.width = canvas.height = 0
      canvas.style.setProperty('--ratio', String(width / height))
      canvases.push(canvas)
      sizes.set(canvas, { width, height })
    }
    scroller.append(...canvases)
    if (pdf.numPages > maxPages) scroller.append(h('p', 'note', `Only the first ${maxPages} pages are shown.`))
    host.replaceChildren(view)
    if (pdf.numPages > maxPages || [...sizes.values()].some((size) => scaleOf(size, 1) === undefined)) onNotWhole()

    const dpr = window.devicePixelRatio || 1
    const near = new Set<HTMLCanvasElement>()
    const painted = new Set<HTMLCanvasElement>()
    let painting: RenderTask | undefined
    // One at a time: a canvas takes one rendering at once
    let queue = Promise.resolve()
    const paint = (canvas: HTMLCanvasElement) => {
      queue = queue
        .then(async () => {
          if (closed || !near.has(canvas)) return
          const size = sizes.get(canvas)!
          const scale = scaleOf(size, canvas.clientWidth * dpr)
          if (scale === undefined) throw new Error(`A page of ${size.width} by ${size.height} points`)
          const target = scale * size.width
          if (target < 1 || Math.abs(target - canvas.width) / target < 0.1) return
          painted.delete(canvas)
          const page = await pdf.getPage(canvases.indexOf(canvas) + 1)
          const viewport = page.getViewport({ scale })
          canvas.width = Math.floor(viewport.width)
          canvas.height = Math.floor(viewport.height)
          painting = page.render({ canvas, viewport })
          await painting.promise
          painted.add(canvas)
        })
        .catch((e) => {
          // A page that could not be painted must not look like an empty one
          if (closed) return
          onNotWhole()
          console.error(`Page ${canvases.indexOf(canvas) + 1} of ${name} was not painted`, e)
          canvas.replaceWith(h('p', 'preview-page-failed', `Page ${canvases.indexOf(canvas) + 1} can't be shown. Download the file to read it.`))
        })
    }

    const nearby = new IntersectionObserver(
      (entries) => {
        for (const { target, isIntersecting } of entries) {
          const canvas = target as HTMLCanvasElement
          if (isIntersecting) near.add(canvas)
          else if (near.delete(canvas)) {
            painted.delete(canvas)
            canvas.width = canvas.height = 0
          }
          if (isIntersecting) paint(canvas)
        }
      },
      { root: scroller, rootMargin: '150% 0px' },
    )
    // The pill follows whichever page crosses the upper third
    const atTop = new IntersectionObserver(
      (entries) => {
        for (const { target, isIntersecting } of entries)
          if (isIntersecting) pill.textContent = `Page ${canvases.indexOf(target as HTMLCanvasElement) + 1} / ${pdf.numPages}`
      },
      { root: scroller, rootMargin: '-30% 0px -65% 0px' },
    )
    pill.textContent = `Page 1 / ${pdf.numPages}`
    // Rotation, the window and the zoom all change how wide a page is shown
    const resized = new ResizeObserver((entries) => entries.forEach(({ target }) => paint(target as HTMLCanvasElement)))
    const last = canvases[canvases.length - 1]
    watching.push(nearby, atTop, resized, watchEnd(scroller, last, onEnd, () => painted.has(last)), { disconnect: () => painting?.cancel() })
    for (const canvas of canvases) {
      nearby.observe(canvas)
      atTop.observe(canvas)
      resized.observe(canvas)
    }
  }

  return {
    done: show(),
    close: () => {
      closed = true
      for (const one of watching) one.disconnect()
      void task?.destroy()
      host.replaceChildren()
    },
  }
}
