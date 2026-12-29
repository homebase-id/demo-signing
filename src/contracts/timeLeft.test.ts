import { describe, expect, it } from 'vitest'
import { deadlineOf } from './deadline'
import { timeLeft } from './timeLeft'

describe('how long is left', () => {
  const now = new Date(2026, 11, 29, 9, 30) // by the clock here, as the deadline is

  it.each([
    ['2026-12-29', 'Ends today'],
    ['2026-12-30', '1 day left'],
    ['2027-01-05', '7 days left'],
  ])('until the end of %s is: %s', (day, words) => {
    expect(timeLeft(deadlineOf(day)!, now)).toBe(words)
  })

  it('counts calendar days, late in the evening too', () => {
    expect(timeLeft(deadlineOf('2026-12-30')!, new Date(2026, 11, 29, 23, 59))).toBe('1 day left')
  })
})
