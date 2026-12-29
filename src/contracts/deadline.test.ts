import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { dayOf, deadlineOf, isPast, timeInWords } from './deadline'

describe('a deadline', () => {
  beforeAll(() => void vi.stubEnv('TZ', 'Europe/Copenhagen'))
  afterAll(() => void vi.unstubAllEnvs())

  it.each([
    ['2026-12-31', '2026-12-31T22:59:59Z', 'winter, an hour ahead of UTC'],
    ['2026-07-01', '2026-07-01T21:59:59Z', 'summer, two hours ahead'],
  ])('is the end of the day %s where the organizer is: %s (%s)', (day, time) => {
    expect(deadlineOf(day)).toBe(time)
    expect(dayOf(time)).toBe(day)
  })

  it('is none when no day is given', () => {
    expect(deadlineOf('')).toBeUndefined()
  })

  it('is past once its second is over', () => {
    const deadline = '2026-12-31T22:59:59Z'

    expect(isPast(deadline, Date.parse(deadline))).toBe(false)
    expect(isPast(deadline, Date.parse(deadline) + 1)).toBe(true)
  })

  it('is shown with its hour, by the clock of the reader', () => {
    expect(timeInWords('2026-12-31T22:59:59Z')).toMatch(/(11|23)[:.]59/)
    expect(timeInWords('soon'), 'what is no time is shown as it stands').toBe('soon')
  })
})
