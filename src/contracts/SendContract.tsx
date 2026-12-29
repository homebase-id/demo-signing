import { useState } from 'react'
import { clientFor } from '../auth/auth'
import { EnvelopeRefused, type Signer } from '../envelope'
import type { Contract } from '../files/contractFile'
import { assertDriveKey, storeContract, type ContractUpload } from '../files/drive'
import { failureToShow } from '../files/refusal'
import { Button } from '../ui/Button'
import { Dialog } from '../ui/Dialog'
import { contractOfDraft, sendToOf, whatIsDone, type Draft } from './draft'
import { sendInPlaceOf, type Replaced, type Sent } from './organizeContract'
import { signAndSend, stepInWords, type SendingStep } from './signAndSend'

// What became of it; and of the one it replaces, why that is not cancelled, in a line for the person
export type OnSent = (sent: Sent & { replaced?: Replaced }, notCancelled?: string) => void

type Props = {
  draft: Draft
  organizer: string
  signer?: Signer // none when the organizer does not sign
  replacing?: { contract: Contract; message: string } // the message is that of the cancel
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
  const others = draft.picked.map((one) => one.odinId)
  const working = step === 'sending'

  const send = async () => {
    setSendingStep(undefined)
    setStep('sending')
    onSending(true)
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
      onSending(false)
      if (line === undefined) return
      // The envelope's refusals are written to be shown
      onFailed(e instanceof EnvelopeRefused ? `Not signed: ${e.message}` : line)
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
