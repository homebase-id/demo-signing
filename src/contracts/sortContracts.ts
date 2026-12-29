import type { Answer } from '../files/answerFile'
import { standingOf, type Known } from './standing'

const partOf = { 'waiting for you': 'forYou', 'waiting for others': 'forOthers', 'in effect': 'done', cancelled: 'done', kept: 'done' } as const

// Each contract is in one of the three, in the order given. One the reader has answered no longer waits for them
export function sortContracts<One extends { known: Known }>(contracts: One[], identity: string, answers: Answer[] = []): Record<'forYou' | 'forOthers' | 'done', One[]> {
  const sorted: Record<'forYou' | 'forOthers' | 'done', One[]> = { forYou: [], forOthers: [], done: [] }
  for (const contract of contracts) sorted[partOf[standingOf(contract.known, identity, answers).is]].push(contract)
  return sorted
}
