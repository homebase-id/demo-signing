import { describe, expect, it } from 'vitest'
import { scaleOf } from './renderPdf'

const a4 = { width: 595, height: 842 }
const bitmapOf = (page: { width: number; height: number }, wanted: number) => {
  const scale = scaleOf(page, wanted)!
  return { width: Math.floor(page.width * scale), height: Math.floor(page.height * scale) }
}

describe('the bitmap of a page', () => {
  it('is as wide as it is shown, for an ordinary page', () => {
    expect(bitmapOf(a4, 780)).toEqual({ width: 780, height: 1103 })
  })

  it.each<[string, { width: number; height: number }]>([
    ['A4 at 300% on a wide screen', a4],
    ['a tall page', { width: 612, height: 14_400 }],
    ['a photo of 48 million pixels', { width: 8000, height: 6000 }],
    ['a photo on its side', { width: 6000, height: 8000 }],
  ])('is never larger than a browser paints: %s', (_, page) => {
    const { width, height } = bitmapOf(page, 6000)

    expect(width).toBeLessThanOrEqual(3000)
    expect(height).toBeLessThanOrEqual(16_384)
    expect(width * height).toBeLessThanOrEqual(16_000_000)
    expect(width, 'and still to be read').toBeGreaterThan(300)
  })

  it.each([
    ['so tall that its terms would be a line of dust', { width: 612, height: 200_000 }],
    ['so wide', { width: 200_000, height: 612 }],
  ])('is none for a page %s: it is said that it cannot be shown', (_, page) => {
    expect(scaleOf(page, 780)).toBeUndefined()
  })
})
