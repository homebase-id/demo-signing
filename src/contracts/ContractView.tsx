import { useEffect, useState } from 'react'
import { clientFor } from '../auth/auth'
import type { Answer } from '../files/answerFile'
import type { Contract } from '../files/contractFile'
import { contractReader, findDocuments, type SentTo } from '../files/drive'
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
  onChanged: (sent?: SentTo) => void // whom the changed contract was sent to, when it was the contract that changed
  onSignInEnded: () => void
  onSignOut: () => void
}

const open = async (identity: string, contract: Contract): Promise<OpenedContract> => {
  const client = clientFor(identity)
  const documents = await findDocuments(client, contract)
  return openContract(contract, documents, contractReader(client, contract, documents), identity)
}

// Opens the contract, and each later version of it that the list brings. The one before stays on the screen until the
// later one is open, and then both change at once: the contract, and what its envelope says. While its documents are on
// their way they are looked for again with each reading of the list, and when the reader asks
export function ContractView({ contract: given, ...props }: ViewProps) {
  const { identity, onSignInEnded } = props
  const [contract, setContract] = useState(given)
  const [shown, setShown] = useState<{ contract: Contract; opened: OpenedContract } | { failed: string }>()
  const waits = !!shown && 'opened' in shown && !shown.opened.documents
  if (contract.versionTag !== given.versionTag || (waits && contract !== given)) setContract(given)

  useEffect(() => {
    let gone = false
    const show = async () => {
      try {
        const opened = await open(identity, contract)
        if (!gone) setShown({ contract, opened })
      } catch (e) {
        const failed = failureToShow('Could not open this contract', identity, e, onSignInEnded)
        if (failed && !gone) setShown({ failed })
      }
    }
    show()
    return () => {
      gone = true
    }
  }, [contract, identity, onSignInEnded])

  if (shown && 'opened' in shown) {
    const lookAgain = async () => {
      const opened = await open(identity, shown.contract)
      setShown((now) => (now === shown ? { ...shown, opened } : now))
    }
    return <ReviewContract {...props} {...shown} onLookAgain={lookAgain} />
  }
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
