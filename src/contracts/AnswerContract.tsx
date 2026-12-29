import { useEffect, useRef, useState } from 'react'
import { EnvelopeRefused, type SignedEnvelope, type Signer } from '../envelope'
import { maxNote, type Answer } from '../files/answerFile'
import type { Contract } from '../files/contractFile'
import { failureToShow } from '../files/refusal'
import { ConfirmQuestion } from '../sign/ConfirmQuestion'
import { useFocusAfterQuestion } from '../sign/useFocusAfterQuestion'
import { WithSigner } from '../sign/WithSigner'
import { declineContract, signContract } from './answerContract'
import { FilesNotAsNamed } from './signOpened'

type Props = {
  contract: Contract
  envelope: SignedEnvelope
  identity: string
  answered?: Answer['answer'] // what the reader answered last, if anything
  onHold: (contract?: Contract) => void // from a question on until it is over, the contract on the screen stays as it is
  onAnswered: (notSentTo: string[]) => void
  onSignInEnded: () => void
  onSignOut: () => void
}

// For somebody who is asked to sign and has not signed
export function AnswerContract({ contract, envelope, identity, answered: before, onHold, onAnswered, onSignInEnded, onSignOut }: Props) {
  const [step, setStep] = useState<'choosing' | 'sign?' | 'decline?'>('choosing')
  const [working, setWorking] = useState<string>()
  const [note, setNote] = useState('')
  const [now, setNow] = useState<Answer['answer']>() // the list, which says it too, is read again meanwhile
  const [failed, setFailed] = useState<string>()
  const choosing = step === 'choosing'
  const { signButton, focusNext: focusSign } = useFocusAfterQuestion(!choosing)
  const { signButton: declineButton, focusNext: focusDecline } = useFocusAfterQuestion(!choosing)

  useEffect(() => {
    if (choosing) return
    onHold(contract)
    return () => onHold(undefined)
  }, [choosing, contract, onHold])

  // Both buttons may be gone after it: the reader goes on at what became of it, unless they went on elsewhere
  const answerLine = useRef<HTMLParagraphElement>(null)
  useEffect(() => {
    if (now && choosing && document.activeElement === document.body) answerLine.current?.focus()
  }, [now, choosing])

  const organizes = contract.from === identity
  const answered = now ?? before

  const ask = (question: 'sign?' | 'decline?') => {
    setFailed(undefined)
    setStep(question)
  }
  const backToChoosing = () => {
    ;(step === 'sign?' ? focusSign : focusDecline)('the Sign button')
    setStep('choosing')
  }
  const answer = async (kind: Answer['answer'], work: () => Promise<string[] | void>) => {
    setWorking(kind === 'signed' ? 'Checking the files and signing…' : 'Sending…')
    try {
      const notSentTo = await work()
      setNow(kind)
      onAnswered(notSentTo ?? [])
    } catch (e) {
      const line = failureToShow(kind === 'signed' ? 'Not signed' : 'Not sent', identity, e, onSignInEnded)
      // These are written to be shown
      if (line) setFailed(e instanceof FilesNotAsNamed || e instanceof EnvelopeRefused ? `Not signed. ${e.message}` : line)
    }
    setWorking(undefined)
    backToChoosing()
  }
  const sign = (signer: Signer) => answer('signed', () => signContract(identity, contract, envelope, signer))
  const decline = () => answer('declined', () => declineContract(identity, contract, note))

  return (
    <>
      <h3>Your answer</h3>
      {answered && (
        <p role="status" ref={answerLine} tabIndex={-1}>
          {answerInWords(answered, contract, identity)}
        </p>
      )}
      {answered !== 'signed' && (
        <div className={choosing ? 'actions' : undefined}>
          <WithSigner identity={identity} onSignInEnded={onSignInEnded} onSignOut={onSignOut}>
            {(signer) =>
              choosing ? (
                <button type="button" className="button" ref={signButton} onClick={() => ask('sign?')}>
                  Sign
                </button>
              ) : (
                step === 'sign?' && (
                  <ConfirmQuestion id="sign-question" confirm="Sign" working={working} onConfirm={() => sign(signer)} onCancel={backToChoosing}>
                    Sign this as <strong>{identity}</strong>?
                  </ConfirmQuestion>
                )
              )
            }
          </WithSigner>
          {choosing && !organizes && answered !== 'declined' && (
            <button type="button" className="button plain" ref={declineButton} onClick={() => ask('decline?')}>
              Decline
            </button>
          )}
        </div>
      )}
      {step === 'decline?' && (
        <ConfirmQuestion
          id="decline-question"
          confirm="Decline"
          working={working}
          onConfirm={decline}
          onCancel={backToChoosing}
          more={
            <>
              <label htmlFor="note">Why (optional). Only {contract.from} sees this</label>
              <textarea id="note" rows={3} maxLength={maxNote} autoFocus readOnly={!!working} value={note} onChange={(e) => setNote(e.target.value)} />
            </>
          }
        >
          Decline to sign as <strong>{identity}</strong>? You can still sign later.
        </ConfirmQuestion>
      )}
      {failed && (
        <p className="error" role="alert">
          {failed}
        </p>
      )}
    </>
  )
}

function answerInWords(answered: Answer['answer'], { from }: Contract, identity: string): string {
  if (answered === 'declined') return `You declined, and ${from} is told. You can still sign.`
  return from === identity ? 'You signed it.' : `You signed it. Your signature is added to the contract when ${from} opens this app.`
}
