// What comes from an identity's public profile is what that person calls themselves: any text at all

const longest = 60
// They would turn the text around them, and so could make a name read as somebody's domain
const turnsText = /[\p{Cc}؜‎‏‪-‮⁦-⁩]/gu

// None when there is no name to show, or when it says no more than the domain does
export function shownName(given: unknown, odinId: string): string | undefined {
  if (typeof given !== 'string') return undefined
  const letters = Array.from(given.replace(turnsText, ' ').replace(/\s+/g, ' ').trim())
  const name = letters.length > longest ? `${letters.slice(0, longest).join('')}…` : letters.join('')
  return name && name.toLowerCase() !== odinId.toLowerCase() ? name : undefined
}

// Of the first and the last word, as Chat makes them
export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean)
  const firstOf = (word: string) => Array.from(word)[0] ?? ''
  return (words.length > 1 ? firstOf(words[0]) + firstOf(words[words.length - 1]) : firstOf(words[0] ?? '')).toUpperCase()
}
