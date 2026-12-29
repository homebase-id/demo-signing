import type { Answer } from '../files/answerFile'
import type { Contract } from '../files/contractFile'
import { standingOf, type Known } from './standing'

export interface SortedContracts {
  forYou: Contract[]
  forOthers: Contract[]
  done: Contract[]
}

const partOf = { 'waiting for you': 'forYou', 'waiting for others': 'forOthers', signed: 'done', cancelled: 'done' } as const

// Each contract is in one of the three, in the order given. One the reader has answered no longer waits for them
export function sortContracts(contracts: Contract[], identity: string, answers: Answer[] = [], known: (contract: Contract) => Known = (one) => one): SortedContracts {
  const sorted: SortedContracts = { forYou: [], forOthers: [], done: [] }
  for (const contract of contracts) sorted[partOf[standingOf(known(contract), identity, answers).is]].push(contract)
  return sorted
}
