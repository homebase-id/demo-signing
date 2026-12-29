import { useEffect, useState } from 'react'
import { clientFor } from '../auth/auth'
import type { Answer } from '../files/answerFile'
import type { Contract } from '../files/contractFile'
import { contractReader } from '../files/drive'
import { failureToShow } from '../files/refusal'
import { Spinner } from '../ui/Icon'
import { TopBar } from '../ui/TopBar'
import { backToList } from './backToList'
import { openContract, type OpenedContract } from './openContract'
import { ReviewContract } from './ReviewContract'
import type { OfTheAnswers } from './takeAnswersIn'
import type { OnHold } from './useHold'

export type ViewProps = {
  contract: Contract
  answers: Answer[]
  ofTheAnswers?: OfTheAnswers
  notSentTo: string[] // who was not sent the contract when it was last changed
  replaced?: Contract // the one that this one says it replaces, when the reader has it
  identity: string
  onHold: OnHold
  onChanged: (notSentTo: string[]) => void
  onSay: (text: string) => void
  onSignInEnded: () => void
  onSignOut: () => void
}

// Opens the contract, and each later version of it that the list brings. The one before stays on the screen until the
// later one is open, and then both change at once: the contract, and what its envelope says
export function ContractView({ contract: given, ...props }: ViewProps) {
  const { identity, onSignInEnded } = props
  const [contract, setContract] = useState(given)
  if (contract.versionTag !== given.versionTag) setContract(given)
  const [shown, setShown] = useState<{ contract: Contract; opened: OpenedContract } | { failed: string }>()

  useEffect(() => {
    let gone = false
    const open = async () => {
      try {
        const opened = await openContract(contract, contractReader(clientFor(identity), contract), identity)
        if (!gone) setShown({ contract, opened })
      } catch (e) {
        const failed = failureToShow('Could not open this contract', identity, e, onSignInEnded)
        if (failed && !gone) setShown({ failed })
      }
    }
    open()
    return () => {
      gone = true
    }
  }, [contract, identity, onSignInEnded])

  if (shown && 'opened' in shown) return <ReviewContract {...props} {...shown} />
  return (
    <>
      <TopBar title={contract.title} back={backToList} />
      {shown ? (
        <p className="notice bad page" role="alert">
          {shown.failed}
        </p>
      ) : (
        <p className="loading" role="status">
          <Spinner size={24} /> Opening…
        </p>
      )}
    </>
  )
}
