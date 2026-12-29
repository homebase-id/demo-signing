import type { Contract } from '../files/contractFile'
import { isNotRead } from '../files/answerFile'
import type { OpenedContract } from './openContract'

export interface Opening {
  shown?: { contract: Contract; opened: OpenedContract }
  failed?: string // the last try
}

export const openedAs = (contract: Contract, opened: OpenedContract): Opening => ({ shown: { contract, opened } })
// What was open stays on the screen
export const failedWith = ({ shown }: Opening, failed: string | undefined): Opening => ({ shown, failed })

// A later version always, and the same one with each reading of the list while something of it is still to be found out
export const isOpenedAnew = ({ shown, failed }: Opening, before: Contract, now: Contract): boolean =>
  before.versionTag !== now.versionTag || (before !== now && (!!failed || (!!shown && (!shown.opened.documents || isNotRead(shown.opened.answer)))))
