import { EnvelopeRefused } from './refused'

export const timeExample = '2026-12-26T14:16:54Z'

// The one spelling: no fraction, no offset, capitals T and Z
const spelling = /^([0-9]{4})-([0-9]{2})-([0-9]{2})T([0-9]{2}):([0-9]{2}):([0-9]{2})Z$/

const secondsInADay = 24 * 60 * 60

// Seconds since 1970; undefined for another spelling or a time that does not exist
export function readTime(text: string): number | undefined {
  const parts = spelling.exec(text)
  if (!parts) return undefined

  const [year, month, day, hour, minute, second] = parts.slice(1).map(Number)
  if (year < 1 || month < 1 || month > 12 || day < 1 || day > daysIn(year, month)) return undefined
  if (hour > 23 || minute > 59 || second > 59) return undefined

  return daysSince1970(year, month, day) * secondsInADay + hour * 3600 + minute * 60 + second
}

// Cut to the whole second, so what is signed is what is written
export function writeTime(time: Date, who: string): string {
  const cut = new Date(Math.floor(time.getTime() / 1000) * 1000)
  const year = cut.getUTCFullYear()
  if (!(year >= 1 && year <= 9999)) throw new EnvelopeRefused(`${who} has a TimeStamp outside the years 0001 to 9999`)

  return cut.toISOString().slice(0, 19) + 'Z'
}

const isLeapYear = (year: number) => (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0

const daysIn = (year: number, month: number) =>
  month === 2 ? (isLeapYear(year) ? 29 : 28) : [4, 6, 9, 11].includes(month) ? 30 : 31

// By the Gregorian calendar, also for years before it was in use
function daysSince1970(year: number, month: number, day: number): number {
  const y = month <= 2 ? year - 1 : year
  const era = Math.floor(y / 400)
  const yearOfEra = y - era * 400
  const dayOfYear = Math.floor((153 * (month > 2 ? month - 3 : month + 9) + 2) / 5) + day - 1
  const dayOfEra = yearOfEra * 365 + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100) + dayOfYear
  return era * 146097 + dayOfEra - 719468
}
