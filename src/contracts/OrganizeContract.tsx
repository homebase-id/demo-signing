import { useEffect, useRef, useState } from 'react'
import { maxMessage, type Contract } from '../files/contractFile'
import { failureToShow } from '../files/refusal'
import { ConfirmQuestion } from '../sign/ConfirmQuestion'
import { useFocusAfterQuestion } from '../sign/useFocusAfterQuestion'
import { linkTo } from '../usePage'
import { timeInWords } from './deadline'
import { cancelContract, remindSigners } from './organizeContract'
import type { Standing } from './standing'
import { useHold, type OnHold } from './useHold'

type Props = {
  contract: Contract
  may: Standing['may']
  identity: string
  onHold: OnHold
  onChanged: (notSentTo: string[], what: 'cancelled' | 'reminded') => void
  onSignInEnded: () => void
}

// For the organizer, while the contract waits for somebody
export function OrganizeContract({ contract, may, identity, onHold, onChanged, onSignInEnded }: Props) {
  const [asking, setAsking] = useState(false)
  const [working, setWorking] = useState(false)
  const [message, setMessage] = useState('')
  const [done, setDone] = useState<string>() // the list, which says it too, is read again meanwhile
  const [failed, setFailed] = useState<string>()
  const { signButton: cancelButton, focusNext } = useFocusAfterQuestion(asking)
  // Also what went wrong stays on the screen: another version of the contract would take it away
  useHold(asking || working || !!failed, contract, onHold)

  // The buttons are gone after it: the reader goes on at what became of it, unless they went on elsewhere
  const doneLine = useRef<HTMLParagraphElement>(null)
  useEffect(() => {
    if (done && document.activeElement === document.body) doneLine.current?.focus()
  }, [done])

  const change = async (what: 'cancelled' | 'reminded', work: () => Promise<string[]>) => {
    setWorking(true)
    setFailed(undefined)
    try {
      const notSentTo = await work()
      setAsking(false)
      setDone(what === 'cancelled' ? 'The contract is cancelled.' : 'Reminded.')
      onChanged(notSentTo, what)
    } catch (e) {
      setFailed(failureToShow(what === 'cancelled' ? 'Not cancelled' : 'Not reminded', identity, e, onSignInEnded))
    }
    setWorking(false)
  }
  const ask = () => {
    setFailed(undefined)
    setAsking(true)
  }
  const dismiss = () => {
    setFailed(undefined)
    focusNext('the Sign button')
    setAsking(false)
  }

  return (
    <>
      <h3>Your contract</h3>
      {contract.reminded && <p>Last reminded {timeInWords(contract.reminded)}.</p>}
      {done ? (
        <p role="status" ref={doneLine} tabIndex={-1}>
          {done}
        </p>
      ) : asking ? (
        <ConfirmQuestion
          id="cancel-question"
          confirm="Cancel the contract"
          dismiss="Keep it"
          working={working ? 'Cancelling…' : undefined}
          onConfirm={() => change('cancelled', () => cancelContract(identity, contract, message))}
          onCancel={dismiss}
          more={
            <>
              <label htmlFor="cancel-message">Message to everybody on it (optional)</label>
              <textarea
                id="cancel-message"
                rows={3}
                maxLength={maxMessage}
                autoFocus
                readOnly={working}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
              />
            </>
          }
        >
          Cancel this contract as <strong>{identity}</strong>? Nobody can sign it after that. It cannot be undone, and it takes back no signature that was
          given.
        </ConfirmQuestion>
      ) : (
        <div className="actions">
          {may.remind && (
            <button type="button" className="button" disabled={working} onClick={() => change('reminded', () => remindSigners(identity, contract))}>
              {working ? 'Reminding…' : 'Remind those who have not signed'}
            </button>
          )}
          {may.cancel && (
            <button type="button" className="button plain" ref={cancelButton} disabled={working} onClick={ask}>
              Cancel the contract
            </button>
          )}
          {may.replace && !working && (
            <a className="button plain" href={linkTo.replace(contract.fileId)}>
              Cancel and make a new one
            </a>
          )}
        </div>
      )}
      {failed && (
        <p className="error" role="alert">
          {failed}
        </p>
      )}
    </>
  )
}
