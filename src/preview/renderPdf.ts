import type { PDFDocumentLoadingTask, PDFDocumentProxy, RenderTask } from 'pdfjs-dist'
import { h, showPages, type PagesView, type Shown } from './pagesView'
import { layersOff, paint, strictly, whatHangsOn, whatIsNotOnThePages } from './readPdf'
import { partsOfPage, readableWidth, type Noted } from './viewed'

// WebDrop's PDF view (odin-js, packages/apps/web-drop-app/src/preview/render-pdf.ts): each page is painted on a canvas at
// the pixel width it is shown at, so it is sharp at every zoom. What differs: only the pages near the screen are painted, as
// Chat's own viewer does, since a phone's browser leaves canvases blank when there are too many; a zoom keeps the reader's
// place; the page count is Chat's pill at the bottom; and the browser's menu is left alone

const maxPages = 100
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

export function renderPdf(host: HTMLElement, blob: Blob, name: string, note: (what: Noted) => void): Shown {
  let task: PDFDocumentLoadingTask | undefined
  let closed = false
  const open: { disconnect: () => void }[] = []

  const show = async () => {
    const [bytes, pdfjs] = await Promise.all([blob.arrayBuffer(), import('pdfjs-dist')])
    pdfjs.GlobalWorkerOptions.workerSrc = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default
    if (closed) return undefined
    // Beside its worker, pdf.js needs these for a scan (JBIG2, JPEG 2000), and for a font the PDF names and does not hold:
    // without them the page stays blank there. The app serves them itself: vite.config.ts
    const served = `${import.meta.env.BASE_URL}pdfjs/`
    task = pdfjs.getDocument({
      ...strictly,
      data: new Uint8Array(bytes), // the worker takes them over
      wasmUrl: `${served}wasm/`,
      cMapUrl: `${served}cmaps/`,
      standardFontDataUrl: `${served}standard_fonts/`,
    })
    return pages(await task.promise)
  }

  const pages = async (pdf: PDFDocumentProxy): Promise<PagesView | undefined> => {
    const notWhole = new Set(await whatIsNotOnThePages(pdf))
    if (pdf.numPages > maxPages) notWhole.add(`It has more than ${maxPages} pages.`)

    const canvases: HTMLCanvasElement[] = []
    const sizes = new Map<HTMLCanvasElement, { width: number; height: number }>()
    for (let n = 1; n <= Math.min(pdf.numPages, maxPages); n++) {
      const page = await pdf.getPage(n)
      for (const why of await whatHangsOn(page)) notWhole.add(why)
      const { width, height } = page.getViewport({ scale: 1 })
      if (closed) return undefined
      const canvas = h('canvas', 'preview-page')
      canvas.setAttribute('role', 'img')
      canvas.setAttribute('aria-label', `${name}, page ${n} of ${pdf.numPages}`)
      canvas.width = canvas.height = 0
      canvas.style.setProperty('--ratio', String(width / height))
      canvases.push(canvas)
      sizes.set(canvas, { width, height })
    }

    const painted = new Set<HTMLCanvasElement>()
    const all = canvases.map((element) => {
      const { width, height } = sizes.get(element)!
      return { element, parts: partsOfPage(height), isShown: () => painted.has(element), readableWidth: () => readableWidth.page(width) }
    })
    // Wide screens open on a whole page; phones on the page width, where text is still readable
    const fit = window.matchMedia('(min-width: 840px)').matches ? 'page' : 'width'
    const view = showPages(host, `The pages of ${name}`, all, fit, note, pdf.numPages)
    const { scroller } = view
    if (pdf.numPages > maxPages) scroller.append(h('p', 'note', `Only the first ${maxPages} pages are shown.`))
    for (const why of notWhole) note({ is: 'not whole', why })

    const dpr = window.devicePixelRatio || 1
    const near = new Set<HTMLCanvasElement>()
    let painting: RenderTask | undefined
    // One at a time: a canvas takes one rendering at once
    let queue = Promise.resolve()
    const paintOn = (canvas: HTMLCanvasElement) => {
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
          const { task, done } = await paint(pdf, page, { canvas, viewport }, () => note({ is: 'not whole', why: layersOff }))
          painting = task
          await done
          painted.add(canvas)
        })
        .catch((e) => {
          // A page that could not be painted must not look like an empty one, or like one without the part that failed
          if (closed) return
          note({ is: 'not whole', why: "It has a page that can't be shown." })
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
          if (isIntersecting) paintOn(canvas)
        }
      },
      { root: scroller, rootMargin: '150% 0px' },
    )
    // Rotation, the window and the zoom all change how wide a page is shown
    const resized = new ResizeObserver((entries) => entries.forEach(({ target }) => paintOn(target as HTMLCanvasElement)))
    open.push(nearby, resized, { disconnect: () => painting?.cancel() }, { disconnect: view.close })
    for (const canvas of canvases) {
      nearby.observe(canvas)
      resized.observe(canvas)
    }
    return view
  }

  return {
    done: show(),
    close: () => {
      closed = true
      for (const one of open) one.disconnect()
      void task?.destroy()
    },
  }
}
