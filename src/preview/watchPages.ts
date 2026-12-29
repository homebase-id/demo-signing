import { partsOf } from './viewed'

// What was there at two looks in a row was in sight: a third of a second at most, and not what a fling or a jump goes past
export const lookEvery = 150

// One page of what is drawn, or all of it
export interface Watched {
  element: Element
  isShown: () => boolean // painted, and at a size that can be read
}

// Asked of the browser, as it may be scrolled away, or under a bar or a dialog
function isInSight(scroller: Element, y: number, page: Document): boolean {
  const { left, width, top, bottom } = scroller.getBoundingClientRect()
  if (y < top || y > bottom) return false
  const there = page.elementFromPoint(left + width / 2, y)
  return !!there && scroller.contains(there)
}

export const isWider = (scroller: Element, page: Element): boolean => page.clientWidth > scroller.clientWidth

const placeOf = ({ top, height }: DOMRect, part: number): number => top + 1 + part * (height - 2)

// Says of each page once that every part of it was in sight. It looks by the clock: that a dialog closes over a document that
// has nothing to scroll is told by no event
export function watchPages(scroller: Element, pages: Watched[], onSeen: (page: number) => void) {
  // The parts of each that were not in sight yet, once it is shown
  const left = new Map(pages.map((_, i) => [i, undefined as number[] | undefined]))
  let before = new Set<string>()
  const timer = setInterval(() => {
    const now = new Set<string>()
    for (const [i, known] of document.visibilityState === 'visible' ? left : []) {
      if (!pages[i].isShown()) continue
      const place = pages[i].element.getBoundingClientRect()
      // Of a page that has to be scrolled sideways only the height of what was seen is known
      if (isWider(scroller, pages[i].element)) continue
      const parts = (known ?? partsOf(place.height)).filter((part) => {
        if (!isInSight(scroller, placeOf(place, part), document)) return true
        now.add(`${i} ${part}`)
        return !before.has(`${i} ${part}`)
      })
      if (parts.length) left.set(i, parts)
      else {
        left.delete(i)
        onSeen(i)
      }
    }
    before = now
    if (!left.size) clearInterval(timer)
  }, lookEvery)

  return {
    disconnect: () => clearInterval(timer),
    // How far below the upper edge of the scroller the first stretch of a page starts that was not in sight yet
    toFirstNotSeen: (at: number): number => {
      const place = pages[at].element.getBoundingClientRect()
      const [notSeen = 0] = left.get(at) ?? []
      const start = partsOf(place.height).findLast((part) => part < notSeen) ?? 0
      return placeOf(place, start) - scroller.getBoundingClientRect().top
    },
  }
}
