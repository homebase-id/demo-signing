// What somebody else wrote is any text at all: the name they call themselves, a title, what a file is called, a message

const longest = 60
// They turn the text around them, and so could make a name read as somebody's domain, or a file's name end as another type
const turnsText = /[\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/g

// As it is shown in a line, and as a file is called that is saved
export const oneLine = (text: string): string => text.replace(turnsText, '').replace(/\p{Cc}+/gu, ' ')
// A message keeps its lines
export const inLines = (text: string): string => text.split(/\r\n?|\n/).map(oneLine).join('\n')

// Not inside a letter
export function cut(text: string): string {
  const letters = Array.from(text)
  return letters.length > longest ? `${letters.slice(0, longest).join('')}…` : text
}

// None when there is no name to show, or when it says no more than the domain does
export function shownName(given: unknown, odinId: string): string | undefined {
  if (typeof given !== 'string') return undefined
  const name = cut(oneLine(given).replace(/\s+/g, ' ').trim())
  return name && name.toLowerCase() !== odinId.toLowerCase() ? name : undefined
}

// Of the first and the last word, as Chat makes them
export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean)
  const firstOf = (word: string) => Array.from(word)[0] ?? ''
  return (words.length > 1 ? firstOf(words[0]) + firstOf(words[words.length - 1]) : firstOf(words[0] ?? '')).toUpperCase()
}
