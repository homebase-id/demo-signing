import { useState } from 'react'
import { sendToOf } from '../connections/signers'
import type { Signer } from '../envelope'
import { failureToShow } from '../files/refusal'
import { Button } from '../ui/Button'
import { Dialog } from '../ui/Dialog'
import { contractOfDraft, whatIsDone, type Draft } from './draft'
import { sendContract, type Sent, type ToSend } from './organizeContract'
import { stepInWords, type SendingStep } from './signAndSend'
import { WhatIsSigned } from './WhatIsSigned'

// What became of it; and of the one it replaces, why that is not cancelled, in a line for the person
export type OnSent = (sent: Sent, notCancelled?: string) => void

type Props = {
  draft: Draft
  organizer: string
  signer?: Signer // none when the organizer does not sign
  replacing?: ToSend['replacing']
  problem?: string // why it cannot go out yet
  onSending: (sending: boolean) => void
  onSent: OnSent
  onFailed: (line: string | undefined) => void
  onSignInEnded: () => void
}

// The last button of New contract, and its question. While it is sent the question stays, and nothing else can be done
export function SendContract({ draft, organizer, signer, replacing, problem, onSending, onSent, onFailed, onSignInEnded }: Props) {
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
    try {
      const toSend = { contract, signer, sendTo: sendToOf(draft.picked), replacing }
      const sent = await sendContract(organizer, toSend, setSendingStep)
      const { title, failed: why } = sent.replaced ?? {}
      onSent(sent, why === undefined ? undefined : failureToShow(`The contract it replaces, ${title}, is not cancelled`, organizer, why, onSignInEnded))
    } catch (e) {
      const line = failureToShow(others.length ? 'Not sent' : 'Not stored', organizer, e, onSignInEnded)
      onSending(false)
      if (line === undefined) return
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
