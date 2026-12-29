import { useState } from 'react'
import { clientFor } from '../auth/auth'
import { EnvelopeRefused, type Signer } from '../envelope'
import { assertDriveKey, storeContract } from '../files/drive'
import type { Contract, ContractUpload } from '../files/contractFile'
import { failureToShow } from '../files/refusal'
import { ConfirmQuestion } from '../sign/ConfirmQuestion'
import { useFocusAfterQuestion } from '../sign/useFocusAfterQuestion'
import { contractOfDraft, sendToOf, whatIsDone, whyNotYet, type Draft } from './draft'
import { sendInPlaceOf, type Replaced, type Sent } from './organizeContract'
import { signAndSend, stepInWords, type SendingStep } from './signAndSend'

// What became of it; and of the one it replaces, why that is not cancelled, in a line for the person
export type OnSent = (sent: Sent & { replaced?: Replaced }, notCancelled?: string) => void

type Props = {
  draft: Draft
  organizer: string
  signer?: Signer // none when the organizer does not sign
  replacing?: { contract: Contract; message: string } // the message is that of the cancel
  onLocked: (locked: boolean) => void // from the question on, what is asked about does not change
  onSent: OnSent
  onSignInEnded: () => void
}

export function SendContract({ draft, organizer, signer, replacing, onLocked, onSent, onSignInEnded }: Props) {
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
    const to = Object.keys(sendTo)
    try {
      // Before the work, not after it: the files may be 500 MB. The sign-in first: when it ended, the key went with it
      clientFor(organizer)
      await assertDriveKey()
      const contract = contractOfDraft(draft, organizer)
      const sendIt = async (): Promise<Sent> => {
        const store = (upload: ContractUpload) => storeContract(clientFor(organizer), upload, sendTo)
        return { title: contract.title, to, notSentTo: await signAndSend(contract, organizer, signer, store, setSendingStep) }
      }
      if (!replacing) return onSent(await sendIt())
      const sent = await sendInPlaceOf(organizer, replacing.contract, replacing.message, sendIt)
      const { title, failed: why } = sent.replaced
      onSent(sent, why === undefined ? undefined : failureToShow(`The contract it replaces, ${title}, is not cancelled`, organizer, why, onSignInEnded))
    } catch (e) {
      const line = failureToShow(to.length ? 'Not sent' : 'Not stored', organizer, e, onSignInEnded)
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
          {replacing && (
            <>
              {' '}
              Then <strong>{replacing.contract.title}</strong> is cancelled.
            </>
          )}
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
