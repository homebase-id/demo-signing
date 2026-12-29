import { getPublicSigningKey } from '@homebase-id/js-lib/auth'
import { useCallback, useEffect, useEffectEvent, useState } from 'react'
import { clientFor } from '../auth/auth'
import { reasonInWords, signedBy, type Answer } from '../files/answerFile'
import type { Contract } from '../files/contractFile'
import { contractReader, findDocuments, type SentTo } from '../files/drive'
import { failureToShow } from '../files/refusal'
import { Button } from '../ui/Button'
import { Icon, Spinner } from '../ui/Icon'
import { TopBar } from '../ui/TopBar'
import { backToList } from './backToList'
import { askWhoSigned, knowing, openContract, withDocuments, type OpenedContract } from './openContract'
import { failedWith, isOpenedAnew, openedAs, type Opening } from './opening'
import { mustGo } from './rejectContract'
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
  notRejected?: string // it is to be rejected, and could not be when that was last tried
  onFails: (contract: Contract, opened: OpenedContract) => void // a contract that is to be rejected
  onChanged: (sent?: SentTo) => void // whom the changed contract was sent to, when it was the contract that changed
  onSignInEnded: () => void
  onSignOut: () => void
}

const open = async (identity: string, contract: Contract, answers: Answer[], show: (opened: OpenedContract) => void): Promise<void> => {
  const client = clientFor(identity)
  const documents = await findDocuments(client, contract)
  const opened = withDocuments(await openContract(contract, contractReader(client, contract), identity, signedBy(identity, contract, answers)), documents)
  show(opened)
  await askWhoSigned(opened, getPublicSigningKey, show)
}

// Each version of the contract that the list brings. The one before stays on the screen until the next is open, and then both
// change at once: the contract, and what its envelope says
export function ContractView({ contract: given, ...props }: ViewProps) {
  const { identity, answers, notRejected, onSignInEnded, onFails } = props
  const [contract, setContract] = useState(given)
  const [is, setIs] = useState<Opening>({})
  const [tries, setTries] = useState(0)
  const [opening, setOpening] = useState(false) // as the reader asked
  if (isOpenedAnew(is, contract, given)) setContract(given)

  const openIt = useEffectEvent((show: (opened: OpenedContract) => void) => open(identity, contract, answers, show))
  useEffect(() => {
    let gone = false
    openIt((opened) => {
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

  // By their key, so also in a later version of the contract
  const [another, setAnother] = useState<ReadonlySet<string>>(new Set())
  const onAnother = useCallback((key: string) => setAnother((before) => new Set(before).add(key)), [])

  const { shown, failed } = is
  const opened = shown && knowing(shown.opened, another)
  const reason = shown && opened && mustGo(shown.contract, opened, identity, answers)
  const reject = () => onFails(shown!.contract, opened!)
  const fails = useEffectEvent(reject)
  const which = shown?.contract
  useEffect(() => {
    if (reason) fails()
  }, [reason, which])

  const failedWithThis = (line: string, busy: boolean, again: () => void) => (
    <div className="notice bad page" role="alert">
      <Icon name="error" />
      <div>
        <p>{line}</p>
        <Button kind="text" busy={busy} busyLabel="Opening…" onClick={again}>
          Try again
        </Button>
      </div>
    </div>
  )
  if (reason)
    return (
      <>
        <TopBar title={contract.title} back={backToList} />
        <p className="loading" role="status">
          {!notRejected && <Spinner size={24} />} This contract is being rejected, and removed: {reasonInWords(reason)}.
        </p>
        {notRejected && failedWithThis(notRejected, false, reject)}
      </>
    )
  if (shown) return <ReviewContract {...props} contract={shown.contract} opened={opened!} onAnother={onAnother} opening={opening} notNewest={failed} onOpenAgain={openAgain} />
  return (
    <>
      <TopBar title={contract.title} back={backToList} />
      {failed ? (
        failedWithThis(failed, opening, openAgain)
      ) : (
        <p className="loading" role="status">
          <Spinner size={24} /> Opening…
        </p>
      )}
    </>
  )
}
