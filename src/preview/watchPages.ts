// How often it looks what is in sight. What was there at two looks in a row was in sight: so for no longer than a third of a
// second, and what a fling or a jump goes past is not
export const lookEvery = 150

// One page of what is drawn, or all of it
export interface Watched {
  element: Element
  parts: readonly number[] // the places down it that have to come in sight, from 0 to 1 (viewed.ts)
  isShown: () => boolean // painted, and at a size that can be read
}

// Whether the document itself stands there: nothing else is found when the browser is asked, be it that the place is scrolled
// away, or that a bar or a dialog is over it
function isInSight(scroller: Element, y: number, page: Document): boolean {
  const { left, width, top, bottom } = scroller.getBoundingClientRect()
  if (y < top || y > bottom) return false
  const there = page.elementFromPoint(left + width / 2, y)
  return !!there && scroller.contains(there)
}

const placeOf = ({ element }: Watched, part: number): number => {
  const { top, height } = element.getBoundingClientRect()
  return top + 1 + part * (height - 2)
}

// Says of each page once that all of it was in sight. It looks by the clock: that a dialog closes over a document that has
// nothing to scroll is told by no event
export function watchPages(scroller: Element, pages: Watched[], onSeen: (page: number) => void) {
  const left = new Map(pages.map((page, i) => [i, new Set(page.parts)]))
  let before = new Set<string>()
  const timer = setInterval(() => {
    const now = new Set<string>()
    for (const [i, parts] of document.visibilityState === 'visible' ? left : []) {
      if (!pages[i].isShown()) continue
      for (const part of parts) {
        if (!isInSight(scroller, placeOf(pages[i], part), document)) continue
        now.add(`${i} ${part}`)
        if (before.has(`${i} ${part}`)) parts.delete(part)
      }
      if (parts.size) continue
      left.delete(i)
      onSeen(i)
    }
    before = now
    if (!left.size) clearInterval(timer)
  }, lookEvery)

  return {
    disconnect: () => clearInterval(timer),
    // How far below the upper edge of the scroller the first stretch of a page starts that was not in sight yet
    toFirstNotSeen: (at: number): number => {
      const notSeen = Math.min(...(left.get(at) ?? []))
      const start = Math.max(0, ...pages[at].parts.filter((part) => part < notSeen))
      return placeOf(pages[at], left.has(at) ? start : 0) - scroller.getBoundingClientRect().top
    },
  }
}
