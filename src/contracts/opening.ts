import type { Contract } from '../files/contractFile'
import type { OpenedContract } from './openContract'

// What a contract's page has: the contract as it was last opened, and why the last try to open it failed
export interface Opening {
  shown?: { contract: Contract; opened: OpenedContract }
  failed?: string
}

export const openedAs = (contract: Contract, opened: OpenedContract): Opening => ({ shown: { contract, opened } })
// What was open stays on the screen
export const failedWith = ({ shown }: Opening, failed: string | undefined): Opening => ({ shown, failed })

// Whether the contract as the list has it by now is opened in place of the one before: a later version always, and the same one
// with each reading of the list while the last try failed or its documents are on their way
export const isOpenedAnew = ({ shown, failed }: Opening, before: Contract, now: Contract): boolean =>
  before.versionTag !== now.versionTag || (before !== now && (!!failed || (!!shown && !shown.opened.documents)))
