import type { Noted } from './viewed'
import { watchPages, type Watched } from './watchPages'

// What a PDF and a picture are shown in: the pages under each other, a bar to make them larger, and a line that says which
// page this is. From WebDrop's PDF view, as renderPdf.ts is

export interface Page extends Omit<Watched, 'element'> {
  element: HTMLElement
  readableWidth: () => number // how wide it has to be shown to be read
  ownWidth?: number // it is shown no wider than that, but for the zoom
}
type Fit = 'width' | 'page'

export interface PagesView {
  scroller: HTMLElement
  goTo: (page: number) => void // to the first part of it that was not seen, at a size that can be read
  close: () => void
}

export interface Shown {
  done: Promise<PagesView | undefined> // it is there, unless it was closed before; fails when it cannot be shown
  close: () => void
}

const zooms = [1, 1.25, 1.5, 2, 3]
const gapAbove = 12

export function h<Tag extends keyof HTMLElementTagNameMap>(tag: Tag, className: string, text?: string): HTMLElementTagNameMap[Tag] {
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

function toolbar(view: HTMLElement, scroller: HTMLElement, atFirst: Fit) {
  let fit = atFirst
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
  tools.setAttribute('aria-label', 'View')
  tools.append(zoom, fits)
  return { tools, apply }
}

// The least of the zooms at which a page is wide enough to be read, for the width there is. None when that is none of them
export const zoomToRead = (readable: number, width: number): number | undefined => {
  const step = zooms.findIndex((zoom) => zoom * width >= readable)
  return step < 0 ? undefined : step
}

// Of how many pages these are the first is said when there are more
export function showPages(host: HTMLElement, name: string, pages: Page[], fit: Fit, note: (what: Noted) => void, of = pages.length): PagesView {
  const view = h('div', 'preview-view')
  const scroller = h('div', 'preview-pages')
  scroller.tabIndex = 0 // the keyboard scrolls what has the focus
  scroller.setAttribute('role', 'region')
  scroller.setAttribute('aria-label', name)
  scroller.append(...pages.map((page) => page.element))
  const pill = h('div', 'preview-pill', `Page 1 / ${of}`)
  pill.hidden = of < 2
  const { tools, apply } = toolbar(view, scroller, fit)
  for (const { element, ownWidth } of pages) if (ownWidth) element.style.setProperty('--own', `${ownWidth}px`)
  view.append(tools, scroller, pill)
  host.replaceChildren(view)
  note({ is: 'drawn', pages: pages.length })

  // As wide as the page would be shown at 100%, fitted to the width
  const widthOf = ({ ownWidth = Infinity }: Page) => Math.min(scroller.clientWidth - 2 * parseFloat(getComputedStyle(scroller).paddingLeft), ownWidth)
  const watching = watchPages(
    scroller,
    pages.map(({ element, parts, isShown, readableWidth }) => ({ element, parts, isShown: () => isShown() && element.clientWidth >= readableWidth() })),
    (page) => note({ is: 'seen', page }),
  )

  // One that nobody can read here at any zoom: known once the place it is in has a width
  const placed = new ResizeObserver(() => {
    if (!scroller.clientWidth) return
    placed.disconnect()
    if (pages.some((page) => zoomToRead(page.readableWidth(), widthOf(page)) === undefined))
      note({ is: 'not whole', why: pages.length > 1 ? 'It has a page that is too large to be read on this screen.' : 'It is too large to be read on this screen.' })
  })
  placed.observe(scroller)

  // The pill follows whichever page crosses the upper third
  const atTop = new IntersectionObserver(
    (entries) => {
      for (const { target, isIntersecting } of entries)
        if (isIntersecting) pill.textContent = `Page ${pages.findIndex((page) => page.element === target) + 1} / ${of}`
    },
    { root: scroller, rootMargin: '-30% 0px -65% 0px' },
  )
  for (const { element } of pages) atTop.observe(element)

  return {
    scroller,
    goTo: (at) => {
      const page = pages[at]
      const step = zoomToRead(page.readableWidth(), widthOf(page))
      if (step !== undefined && page.element.clientWidth < page.readableWidth()) apply('width', step)
      // A picture is followed to its end from where the reader is
      if (page.parts.length > 1) scroller.scrollTop += watching.toFirstNotSeen(at) - gapAbove
    },
    close: () => {
      watching.disconnect()
      placed.disconnect()
      atTop.disconnect()
      host.replaceChildren()
    },
  }
}
