import type { Contract } from '../files/contractFile'
import { isPast } from './deadline'

export interface SortedContracts {
  forYou: Contract[]
  forOthers: Contract[]
  done: Contract[]
}

const toSign = ({ signers, signed }: Contract) => signers.filter((signer) => !signed.includes(signer))

// Each contract is in one of the three, in the order given
export function sortContracts(contracts: Contract[], identity: string): SortedContracts {
  const sorted: SortedContracts = { forYou: [], forOthers: [], done: [] }
  for (const contract of contracts) {
    const waitsFor = toSign(contract)
    if (!waitsFor.length) sorted.done.push(contract)
    else if (waitsFor.includes(identity)) sorted.forYou.push(contract)
    else sorted.forOthers.push(contract)
  }
  return sorted
}

// A contract everybody has signed is never overdue
export const isOverdue = (contract: Contract, now?: number): boolean =>
  !!contract.deadline && isPast(contract.deadline, now) && toSign(contract).length > 0
