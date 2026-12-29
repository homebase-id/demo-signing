import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { watchEnd } from './watchEnd'

// A window 800 high. The scroller has 100 to 700 of it, and what stands at a height is what is on top there
const page = { visibilityState: 'visible', elementFromPoint: (_: number, y: number) => stands(y) as Element | null }
let stands: (y: number) => unknown
let end: number // of what is drawn

const drawn = { getBoundingClientRect: () => ({ bottom: end }) } as Element
const scroller = { getBoundingClientRect: () => ({ left: 0, width: 400 }), contains: (one: unknown) => one === scroller || one === drawn } as unknown as Element

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('document', page)
  page.visibilityState = 'visible'
  end = 600
  stands = (y) => (y < 0 || y > 800 ? null : y >= 100 && y <= 700 ? (y < end ? drawn : scroller) : 'the bar of the page')
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const watched = (isPainted?: () => boolean) => {
  const onEnd = vi.fn()
  const { disconnect } = watchEnd(scroller, drawn, onEnd, isPainted)
  return { disconnect, times: () => (vi.advanceTimersByTime(1000), onEnd.mock.calls.length) }
}

describe('the end of a document', () => {
  it('that fits on the screen is seen, once', () => {
    const { times } = watched()

    expect(times()).toBe(1)
    expect(times()).toBe(1)
  })

  it('is not seen before it is painted', () => {
    let isPainted = false
    const { times } = watched(() => isPainted)

    expect(times()).toBe(0)
    isPainted = true
    expect(times()).toBe(1)
  })

  it('of a long one is seen when it was scrolled to', () => {
    end = 5000
    const { times } = watched()

    expect(times()).toBe(0)
    end = 750 // under the edge of the scroller, where a bar of the page stands
    expect(times()).toBe(0)
    end = 690
    expect(times()).toBe(1)
  })

  it('is not seen under a dialog, and is when that is gone', () => {
    const open = stands
    stands = () => 'a dialog'
    const { times } = watched()

    expect(times()).toBe(0)
    stands = open
    expect(times()).toBe(1)
  })

  it('is not seen in a tab that is not looked at, nor after the document is gone', () => {
    page.visibilityState = 'hidden'
    const { times, disconnect } = watched()

    expect(times()).toBe(0)
    disconnect()
    page.visibilityState = 'visible'
    expect(times()).toBe(0)
  })
})
