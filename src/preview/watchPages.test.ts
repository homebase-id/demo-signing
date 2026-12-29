import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { watchPages } from './watchPages'

// A window 800 high. The scroller has 100 to 700 of it, the pages are in it one under the other, and what stands at a height
// is what is on top there
const window = { visibilityState: 'visible', elementFromPoint: (_: number, y: number) => stands(y) as Element | null }
let stands: (y: number) => unknown
let scrolled = 0
let heights: number[]

const inside = {}
let wide = 400
const scroller = { clientWidth: 400, getBoundingClientRect: () => ({ left: 0, width: 400, top: 100, bottom: 700 }), contains: (one: unknown) => one === inside } as unknown as Element
const elementOf = (i: number) =>
  ({ get clientWidth() { return wide }, getBoundingClientRect: () => ({ top: 100 - scrolled + heights.slice(0, i).reduce((sum, one) => sum + one, 0), height: heights[i] }) }) as unknown as Element

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('document', window)
  window.visibilityState = 'visible'
  scrolled = 0
  wide = 400
  stands = (y) => (y < 0 || y > 800 ? null : y >= 100 && y <= 700 ? inside : 'the bar of the page')
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const watched = (tall: number[], isShown: (page: number) => boolean = () => true) => {
  heights = tall
  const seen: number[] = []
  const watching = watchPages(
    scroller,
    tall.map((_, i) => ({ element: elementOf(i), isShown: () => isShown(i) })),
    (page) => seen.push(page),
  )
  return { ...watching, seen }
}
const aThird = () => vi.advanceTimersByTime(334)
// As a finger or a wheel goes, so many pixels in a second
const scrollTo = (to: number, perSecond: number) => {
  while (scrolled < to) {
    scrolled = Math.min(to, scrolled + perSecond / 100)
    vi.advanceTimersByTime(10)
  }
}

describe('the pages of a document', () => {
  it('that are on the screen are seen after no more than a third of a second, each once', () => {
    const { seen } = watched([250, 250])

    expect(seen).toEqual([])
    aThird()
    expect(seen).toEqual([0, 1])
    aThird()
    expect(seen).toEqual([0, 1])
  })

  it('are all seen by who scrolls through them at the pace of a reader, and of one who looks them over', () => {
    for (const pace of [300, 1500]) {
      scrolled = 0
      const { seen } = watched(Array(10).fill(1100))

      if (pace > 1000) aThird() // the first page is there before anybody hurries on
      scrollTo(10_400, pace)
      aThird()

      expect(seen, `${pace} pixels a second`).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9])
    }
  })

  it('that somebody jumped over are not seen: only the last one is, and only what was in sight of it', () => {
    const { seen } = watched(Array(10).fill(500))
    aThird()
    scrolled = 4400
    aThird()

    expect(seen).toEqual([0, 9])
  })

  it('that went by in a fling are not seen', () => {
    const { seen } = watched(Array(100).fill(500))
    aThird()
    scrollTo(20_000, 12_000)

    expect(seen).toEqual([0])
  })

  it('are not seen when a part between their upper and their lower edge was not: one as tall as twenty', () => {
    const { seen, toFirstNotSeen } = watched([10_000])
    aThird()
    scrolled = 9400
    aThird()
    expect(seen).toEqual([])

    scrolled = 0
    expect(toFirstNotSeen(0), 'under what was seen of it').toBeGreaterThan(400)
    scrollTo(9400, 1500)
    expect(seen).toEqual([0])
  })

  it('are not seen while they are not painted, or too small to be read', () => {
    let isShown = false
    const { seen } = watched([500], () => isShown)

    aThird()
    expect(seen).toEqual([])
    isShown = true
    aThird()
    expect(seen).toEqual([0])
  })

  it('are not seen while they are wider than what they are shown in: nobody knows of the sides', () => {
    wide = 401
    const { seen } = watched([500])

    aThird()
    expect(seen).toEqual([])
    wide = 400
    aThird()
    expect(seen).toEqual([0])
  })

  it('are not seen under a dialog or a bar, and are when that is gone', () => {
    const open = stands
    stands = (y) => (y > 400 ? 'a dialog' : open(y))
    const { seen } = watched([500])

    aThird()
    expect(seen).toEqual([])
    stands = open
    aThird()
    expect(seen).toEqual([0])
  })

  it('are not seen in a tab that is not looked at, nor after the document is gone', () => {
    window.visibilityState = 'hidden'
    const { seen, disconnect } = watched([500])

    aThird()
    expect(seen).toEqual([])
    disconnect()
    window.visibilityState = 'visible'
    aThird()
    expect(seen).toEqual([])
  })
})

// A long text whose terms stand in its middle, or a picture as tall as twenty screens
describe('a text or a picture', () => {
  it('is not seen by who jumps to its end: it leads to the first part that was not, and is once all of it came by', () => {
    const { seen, toFirstNotSeen } = watched([5000])
    aThird()
    scrolled = 4400
    aThird()
    expect(seen).toEqual([])

    scrolled += toFirstNotSeen(0)
    expect(scrolled).toBeGreaterThan(300)
    expect(scrolled).toBeLessThan(700)
    aThird()
    scrollTo(4400, 1500)
    expect(seen).toEqual([0])
  })

  it('has the parts it had when it is made larger, and those that were seen stay so', () => {
    const { seen } = watched([1000])
    aThird()
    heights = [2000]
    scrolled = 900
    aThird()
    expect(seen).toEqual([])
    scrolled = 1400
    aThird()
    expect(seen).toEqual([0])
  })
})
