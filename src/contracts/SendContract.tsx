import { useState } from 'react'
import { clientFor } from '../auth/auth'
import { EnvelopeRefused, type Signer } from '../envelope'
import { assertDriveKey, storeContract } from '../files/drive'
import { failureToShow } from '../files/refusal'
import { ConfirmQuestion } from '../sign/ConfirmQuestion'
import { useFocusAfterQuestion } from '../sign/useFocusAfterQuestion'
import { contractOfDraft, sendToOf, whatIsDone, whyNotYet, type Draft } from './draft'
import { signAndSend, stepInWords, type SendingStep } from './signAndSend'

export interface Sent {
  title: string
  sentToAnyone: boolean
  notSentTo: string[]
}

type Props = {
  draft: Draft
  organizer: string
  signer?: Signer // none when the organizer does not sign
  onLocked: (locked: boolean) => void // from the question on, what is asked about does not change
  onSent: (sent: Sent) => void
  onSignInEnded: () => void
}

export function SendContract({ draft, organizer, signer, onLocked, onSent, onSignInEnded }: Props) {
  const [step, setStep] = useState<'writing' | 'asking' | 'sending'>('writing')
  const [sendingStep, setSendingStep] = useState<SendingStep>()
  const [failed, setFailed] = useState<string>()
  const { signButton, focusNext } = useFocusAfterQuestion(step !== 'writing')

  const what = whatIsDone(draft)
  const problem = whyNotYet(draft, organizer)

  const backToWriting = () => {
    focusNext('the Sign button')
    setStep('writing')
    onLocked(false)
  }

  const send = async () => {
    setSendingStep(undefined)
    setStep('sending')
    const sendTo = sendToOf(draft)
    const others = Object.keys(sendTo).length
    try {
      // Before the work, not after it: the files may be 500 MB. The sign-in first: when it ended, the key went with it
      clientFor(organizer)
      await assertDriveKey()
      const contract = contractOfDraft(draft, organizer)
      const notSentTo = await signAndSend(
        contract,
        organizer,
        signer,
        (upload) => storeContract(clientFor(organizer), upload, sendTo),
        setSendingStep,
      )
      onSent({ title: contract.title, sentToAnyone: others > notSentTo.length, notSentTo })
    } catch (e) {
      const line = failureToShow(others ? 'Not sent' : 'Not stored', organizer, e, onSignInEnded)
      if (line === undefined) return
      // The envelope's refusals are written to be shown
      setFailed(e instanceof EnvelopeRefused ? `Not signed: ${e.message}` : line)
      backToWriting()
    }
  }

  const ask = () => {
    setFailed(undefined)
    setStep('asking')
    onLocked(true)
  }

  return (
    <>
      {step === 'writing' && (
        <div className="actions">
          <button
            type="button"
            className="button"
            ref={signButton}
            disabled={!!problem}
            aria-describedby={problem ? 'not-yet' : undefined}
            onClick={ask}
          >
            {what}
          </button>
          {problem && (
            <span id="not-yet" className="note">
              {problem}
            </span>
          )}
        </div>
      )}
      {step === 'asking' && (
        <ConfirmQuestion id="confirm-contract-question" confirm={what} onConfirm={send} onCancel={backToWriting}>
          {what} as <strong>{organizer}</strong>?
        </ConfirmQuestion>
      )}
      {step === 'sending' && <p role="status">{sendingStep && stepInWords(sendingStep, organizer)}</p>}

      {failed && (
        <p className="error" role="alert">
          {failed}
        </p>
      )}
    </>
  )
}
