// Whether the lower edge of what is drawn is in sight: nothing else is there when the browser is asked what stands at it, be
// it that it is scrolled away, or that a bar or a dialog is over it
export function isEndInSight(scroller: Element, drawn: Element, page: Pick<Document, 'elementFromPoint' | 'visibilityState'> = document): boolean {
  if (page.visibilityState !== 'visible') return false
  const { left, width } = scroller.getBoundingClientRect()
  const there = page.elementFromPoint(left + width / 2, drawn.getBoundingClientRect().bottom - 1)
  return !!there && scroller.contains(there)
}

// Says once that the end was in sight, after what is there is painted. It looks by the clock: that a dialog closes over a
// document that has nothing to scroll is told by no event
export function watchEnd(scroller: Element, drawn: Element, onEnd: () => void, isPainted: () => boolean = () => true): { disconnect: () => void } {
  const timer = setInterval(() => {
    if (!isPainted() || !isEndInSight(scroller, drawn)) return
    clearInterval(timer)
    onEnd()
  }, 200)
  return { disconnect: () => clearInterval(timer) }
}
