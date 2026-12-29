import { dayOf } from './deadline'

const aDay = 24 * 60 * 60 * 1000
const dayNumber = (day: string) => Math.round(Date.parse(day) / aDay)

// How long is left, in days as the reader's calendar has them. For a deadline that is not over: whether it is, is for
// standing.ts to say
export function timeLeft(deadline: string, now = new Date()): string {
  const today = dayNumber(dayOf(now.toISOString().replace(/\.\d+Z$/, 'Z')))
  const days = dayNumber(dayOf(deadline)) - today
  if (Number.isNaN(days)) return `until ${deadline}`
  if (days <= 0) return 'Ends today'
  return days === 1 ? '1 day left' : `${days} days left`
}
