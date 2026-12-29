import type { Contract } from '../files/contractFile'

const holds = (text: string, query: string) => text.toLowerCase().includes(query.trim().toLowerCase())

// By name or domain, as Chat searches: the name as far as it is known by now
export const isPersonFound = (query: string, odinId: string, names: ReadonlyMap<string, string>): boolean =>
  holds(odinId, query) || holds(names.get(odinId) ?? '', query)

export const isContractFound = (query: string, { title, from, signers }: Pick<Contract, 'title' | 'from' | 'signers'>, names: ReadonlyMap<string, string>): boolean =>
  holds(title, query) || [from, ...signers].some((odinId) => isPersonFound(query, odinId, names))

// Under the first letter of the domain. Chat goes by the name; here that is known only once somebody was on the screen,
// and the list must not move under the reader
export function byLetter(odinIds: string[]): { letter: string; odinIds: string[] }[] {
  const groups: { letter: string; odinIds: string[] }[] = []
  for (const odinId of [...odinIds].sort()) {
    const letter = odinId[0].toUpperCase()
    if (groups.at(-1)?.letter !== letter) groups.push({ letter, odinIds: [] })
    groups.at(-1)!.odinIds.push(odinId)
  }
  return groups
}
