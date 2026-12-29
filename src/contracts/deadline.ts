import { readTime, writeTime } from '../envelope/time'

// The end of a day as a date box gives it (2026-12-31), by the clock of this browser, in the format's one spelling
export function deadlineOf(day: string): string | undefined {
  if (!day) return undefined
  const [year, month, date] = day.split('-').map(Number)
  return writeTime(new Date(year, month - 1, date, 23, 59, 59), 'The deadline')
}

export const isPast = (deadline: string, now = Date.now()): boolean => (readTime(deadline) ?? Infinity) * 1000 < now

// With the hour: where the reader is, the organizer's day may end at another one
export function timeInWords(time: string): string {
  const seconds = readTime(time)
  return seconds === undefined ? time : new Date(seconds * 1000).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })
}
