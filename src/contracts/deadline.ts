import { readTime, writeTime } from '../envelope/time'

// The last day a date box takes: the format's times end with the year 9999, and that day may end later in UTC
export const lastDay = '9999-12-30'

// The end of a day as a date box gives it (2026-12-31), by the clock of this browser, in the format's one spelling. None for
// no day, and for one that has no such spelling: a date box takes a year of five digits
export function deadlineOf(day: string): string | undefined {
  if (!/^\d{4}-\d\d-\d\d$/.test(day) || day > lastDay) return undefined
  const [year, month, date] = day.split('-').map(Number)
  return writeTime(new Date(year, month - 1, date, 23, 59, 59), 'The deadline')
}

// The day it is the end of, as a date box takes it
export function dayOf(deadline: string): string {
  const time = new Date((readTime(deadline) ?? NaN) * 1000)
  const twoDigits = (number: number) => String(number).padStart(2, '0')
  return `${time.getFullYear()}-${twoDigits(time.getMonth() + 1)}-${twoDigits(time.getDate())}`
}

export const isPast = (deadline: string, now = Date.now()): boolean => (readTime(deadline) ?? Infinity) * 1000 < now

// On 29 Dec, and with the year when that is another one
export function dayInWords(time: string, now = new Date()): string {
  const day = new Date((readTime(time) ?? NaN) * 1000)
  return day.toLocaleDateString([], { day: 'numeric', month: 'short', ...(day.getFullYear() !== now.getFullYear() && { year: 'numeric' }) })
}

// With the hour: where the reader is, the organizer's day may end at another one
export function timeInWords(time: string): string {
  const seconds = readTime(time)
  return seconds === undefined ? time : new Date(seconds * 1000).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })
}
