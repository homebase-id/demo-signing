// What somebody else wrote is any text at all: the name they call themselves, a title, what a file is called, a message

const longest = 60

// Text is what is seen of it: letters, marks, numbers, punctuation, symbols and spaces. Anything else could hide in it, or turn
// what stands around it: but for a joiner and a variation selector, where a script or an emoji is written with one
const joined = `(?:(?=[\\p{L}\\p{M}])[${['Arab', 'Syrc', 'Nkoo', 'Mong', 'Deva', 'Beng', 'Guru', 'Gujr', 'Orya', 'Taml', 'Telu', 'Knda', 'Mlym', 'Sinh', 'Khmr', 'Mymr', 'Tibt']
  .map((script) => `\\p{scx=${script}}`)
  .join('')}])`
const taken = [
  `(?<=${joined})[\\u200C\\u200D](?=${joined})`,
  '(?<=[\\p{Extended_Pictographic}\\p{Emoji_Modifier}\\uFE0F])\\u200D(?=\\p{Extended_Pictographic})',
  '(?<=\\p{Extended_Pictographic})[\\uFE0E\\uFE0F]',
  '(?<=[0-9#*])\\uFE0F(?=\\u20E3)',
  '(?<=\\p{Script=Han})[\\uFE00-\\uFE02\\u{E0100}-\\u{E01EF}]',
]
const unseen = `(?!${taken.join('|')})[\\p{C}\\p{Default_Ignorable_Code_Point}\\p{Zl}\\p{Zp}]`
const [hasUnseen, allUnseen] = [new RegExp(unseen, 'u'), new RegExp(unseen, 'gu')]

export const isPlainLine = (text: string): boolean => !hasUnseen.test(text)
export const isPlainText = (text: string): boolean => isPlainLine(text.replace(/[\t\r\n]/g, ' '))

// As it is shown in a line, and as a file is called that is saved
export const oneLine = (text: string): string => text.replace(/\p{Cc}+/gu, ' ').replace(allUnseen, '')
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
