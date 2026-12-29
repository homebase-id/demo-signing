import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { dayOf, deadlineOf, isPast, lastDay, timeInWords } from './deadline'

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

  it('is none for a day the format has no time for, and never fails: a date box takes a year of five digits', () => {
    for (const day of ['20261-01-01', '275760-09-13', '9999-12-31', 'soon']) expect(deadlineOf(day), day).toBeUndefined()
    for (const zone of ['Etc/GMT+12', 'Pacific/Kiritimati']) {
      vi.stubEnv('TZ', zone)
      expect(deadlineOf(lastDay), zone).toMatch(/^9999-12-3[01]T/)
    }
    vi.stubEnv('TZ', 'Europe/Copenhagen')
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
