import { gapAbove, h, type Shown } from './pagesView'
import type { Noted } from './viewed'
import { watchPages } from './watchPages'

// Its lines are broken at the width there is, so it is one page of its own height
export function renderText(host: HTMLElement, { text, cut }: { text: string; cut: boolean }, name: string, note: (what: Noted) => void): Shown {
  const scroller = h('div', 'preview-text')
  scroller.tabIndex = 0
  scroller.setAttribute('role', 'region')
  scroller.setAttribute('aria-label', `Contents of ${name}`)
  const drawn = h('pre', '', text)
  drawn.dir = 'auto'
  scroller.append(drawn)
  host.replaceChildren(scroller)

  note({ is: 'drawn', pages: 1 })
  if (cut) note({ is: 'not whole', why: 'Only the first 2 MB are shown.' })
  const watching = watchPages(scroller, [{ element: drawn, isShown: () => true }], (page) => note({ is: 'seen', page }))
  const close = () => {
    watching.disconnect()
    host.replaceChildren()
  }
  return { done: Promise.resolve({ scroller, goTo: (page) => (scroller.scrollTop += watching.toFirstNotSeen(page) - gapAbove), close }), close }
}
