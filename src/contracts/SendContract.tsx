import { useState } from 'react'
import { sendToOf } from '../connections/signers'
import type { Signer } from '../envelope'
import { failureToShow, NotKnown } from '../files/refusal'
import { Button } from '../ui/Button'
import { Dialog } from '../ui/Dialog'
import { contractOfDraft, whatIsDone, type Draft } from './draft'
import { sendContract, type Sent, type ToSend } from './organizeContract'
import { isAlone, stepInWords, type SendingStep } from './signAndSend'
import { WhatIsSigned } from './WhatIsSigned'

type Props = {
  draft: Draft
  organizer: string
  signer?: Signer // none when the organizer does not sign
  replacing?: ToSend['replacing']
  problem?: string // why it cannot go out yet
  onSending: (sending: boolean) => void
  onSent: (sent: Sent) => void
  onNotKnown: (toSend: ToSend, failed: NotKnown) => void
  onFailed: (line: string | undefined) => void
  onSignInEnded: () => void
}

// The last button of New contract, and its question. While it is sent the question stays, and nothing else can be done
export function SendContract({ draft, organizer, signer, replacing, problem, onSending, onSent, onNotKnown, onFailed, onSignInEnded }: Props) {
  const [step, setStep] = useState<'writing' | 'asking' | 'sending'>('writing')
  const [sendingStep, setSendingStep] = useState<SendingStep>()

  const what = whatIsDone(draft)
  const contract = contractOfDraft(draft, organizer)
  const others = draft.picked.map((one) => one.odinId)
  const working = step === 'sending'

  const send = async () => {
    setSendingStep(undefined)
    setStep('sending')
    onSending(true)
    const toSend = { contract, signer, sendTo: sendToOf(draft.picked), replacing }
    try {
      onSent(await sendContract(organizer, toSend, setSendingStep))
    } catch (e) {
      const line = e instanceof NotKnown ? undefined : failureToShow(others.length ? 'Not sent' : 'Not stored', organizer, e, onSignInEnded)
      onSending(false)
      if (e instanceof NotKnown) onNotKnown(toSend, e)
      else if (line === undefined) return
      onFailed(line)
      setStep('writing')
    }
  }

  const ask = () => {
    onFailed(undefined)
    setStep('asking')
  }
  const dismiss = () => setStep('writing')

  return (
    <>
      <Button disabled={!!problem} aria-describedby="step-problem" onClick={ask}>
        {what}
      </Button>
      {step !== 'writing' && (
        <Dialog
          title={`${what}?`}
          dismissible={!working}
          onDismiss={dismiss}
          buttons={
            <>
              <Button kind="text" disabled={working} onClick={dismiss}>
                Cancel
              </Button>
              <Button kind="text" busy={working} busyLabel={others.length ? 'Sending…' : 'Storing…'} onClick={send}>
                {what}
              </Button>
            </>
          }
        >
          <p>
            {what} <strong className="quoted">{draft.title.trim()}</strong> as <strong>{organizer}</strong>?
          </p>
          {signer && <WhatIsSigned {...contract} documents={contract.files.length} />}
          {others.length > 0 && <p>It goes to {others.join(', ')}.</p>}
          {signer && isAlone(contract, organizer) && (
            <p>Nobody else signs it, so it is closed at once: it takes effect, and you cannot withdraw your signature, cancel it or change it after that.</p>
          )}
          {replacing && (
            <p>
              Then <strong className="quoted">{replacing.contract.title}</strong> is cancelled.
            </p>
          )}
          <p className="note progress" role="status">
            {working && sendingStep && stepInWords(sendingStep, organizer)}
          </p>
        </Dialog>
      )}
    </>
  )
}
