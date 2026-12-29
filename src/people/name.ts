// What somebody else wrote is any text at all: the name they call themselves, a title, what a file is called, a message

const longest = 60
// They turn the text around them, and so could make a name read as somebody's domain, or a file's name end as another type
export const turning = '\\u061C\\u200E\\u200F\\u202A-\\u202E\\u2066-\\u2069'
const turnsText = new RegExp(`[${turning}]`, 'g')

// As it is shown in a line, and as a file is called that is saved
export const oneLine = (text: string): string => text.replace(turnsText, '').replace(/\p{Cc}+/gu, ' ')
// A message keeps its lines
export const inLines = (text: string): string => text.split(/\r\n?|\n/).map(oneLine).join('\n')

// Not inside a letter
export function cut(text: string): string {
  const letters = Array.from(text)
  return letters.length > longest ? `${letters.slice(0, longest).join('')}…` : text
}

// Whatever reads as a domain name, in any letters: words with dots between them, the last of two letters or more
const domains = /[\p{L}\p{N}\p{M}_-]+(?:\.[\p{L}\p{N}\p{M}_-]+)*\.\p{L}[\p{L}\p{N}\p{M}-]+/gu
// Written as a browser reads it: the other dots there are, and nothing that cannot be seen
const asADomain = (text: string) => text.normalize('NFKC').replace(/[\p{Cf}\p{Mn}]/gu, '').replaceAll('。', '.').toLowerCase()

// None when there is no name to show, when it says no more than the domain does, and when it names another domain: the
// domain is what says who somebody is, and a name must not say that they are somebody else
export function shownName(given: unknown, odinId: string): string | undefined {
  if (typeof given !== 'string') return undefined
  const name = oneLine(given).replace(/\s+/g, ' ').trim()
  const own = odinId.toLowerCase()
  if (!name || name.toLowerCase() === own) return undefined
  return asADomain(name).match(domains)?.some((domain) => domain !== own) ? undefined : cut(name)
}

// Of the first and the last word, as Chat makes them
export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean)
  const firstOf = (word: string) => Array.from(word)[0] ?? ''
  return (words.length > 1 ? firstOf(words[0]) + firstOf(words[words.length - 1]) : firstOf(words[0] ?? '')).toUpperCase()
}
