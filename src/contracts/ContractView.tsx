import { getPublicSigningKey } from '@homebase-id/js-lib/auth'
import { useEffect, useState } from 'react'
import { clientFor } from '../auth/auth'
import type { Answer } from '../files/answerFile'
import type { Contract } from '../files/contractFile'
import { contractReader, findDocuments, type SentTo } from '../files/drive'
import { failureToShow } from '../files/refusal'
import { Button } from '../ui/Button'
import { Icon, Spinner } from '../ui/Icon'
import { TopBar } from '../ui/TopBar'
import { backToList } from './backToList'
import { askWhoSigned, openContract, type OpenedContract } from './openContract'
import { failedWith, isOpenedAnew, openedAs, type Opening } from './opening'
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

const open = async (identity: string, contract: Contract, show: (opened: OpenedContract) => void): Promise<void> => {
  const client = clientFor(identity)
  const documents = await findDocuments(client, contract)
  const opened = await openContract(contract, documents, contractReader(client, contract, documents), identity)
  show(opened)
  await askWhoSigned(opened, getPublicSigningKey, show)
}

// Opens the contract, and each later version of it that the list brings. The one before stays on the screen until the
// later one is open, and then both change at once: the contract, and what its envelope says. It is opened again with each
// reading of the list while that failed or its documents are on their way, and when the reader asks
export function ContractView({ contract: given, ...props }: ViewProps) {
  const { identity, onSignInEnded } = props
  const [contract, setContract] = useState(given)
  const [is, setIs] = useState<Opening>({})
  const [tries, setTries] = useState(0)
  const [opening, setOpening] = useState(false) // as the reader asked
  if (isOpenedAnew(is, contract, given)) setContract(given)

  useEffect(() => {
    let gone = false
    open(identity, contract, (opened) => {
      if (gone) return
      setIs(openedAs(contract, opened))
      setOpening(false)
    }).catch((e) => {
      const line = failureToShow('Could not open this contract', identity, e, onSignInEnded)
      if (gone) return
      setIs((before) => failedWith(before, line))
      setOpening(false)
    })
    return () => {
      gone = true
    }
  }, [contract, tries, identity, onSignInEnded])

  const openAgain = () => {
    setOpening(true)
    setTries((count) => count + 1)
  }

  const { shown, failed } = is
  if (shown) return <ReviewContract {...props} {...shown} opening={opening} notNewest={failed} onOpenAgain={openAgain} />
  return (
    <>
      <TopBar title={contract.title} back={backToList} />
      {failed ? (
        <div className="notice bad page" role="alert">
          <Icon name="error" />
          <div>
            <p>{failed}</p>
            <Button kind="text" busy={opening} busyLabel="Opening…" onClick={openAgain}>
              Try again
            </Button>
          </div>
        </div>
      ) : (
        <p className="loading" role="status">
          <Spinner size={24} /> Opening…
        </p>
      )}
    </>
  )
}
