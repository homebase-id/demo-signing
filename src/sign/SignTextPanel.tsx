import { useState } from 'react'
import { EnvelopeRefused, type Signer } from '../envelope'
import { ConfirmQuestion } from './ConfirmQuestion'
import { SignedEnvelopeBox } from './SignedEnvelopeBox'
import { envelopeAsJson, signText } from './signText'
import { useFocusAfterQuestion } from './useFocusAfterQuestion'

export function SignTextPanel({ signer }: { signer: Signer }) {
  const [text, setText] = useState('')
  const [step, setStep] = useState<'writing' | 'asking' | 'signing'>('writing')
  const [signed, setSigned] = useState<string>()
  const [failed, setFailed] = useState<string>()
  const { signButton, signedBox, focusNext } = useFocusAfterQuestion(step !== 'writing')

  const sign = async () => {
    setStep('signing')
    try {
      setSigned(envelopeAsJson(await signText(text, signer)))
      focusNext('the signed envelope')
    } catch (e) {
      console.error(e)
      // The envelope's refusals are written to be shown; anything else is for the console
      setFailed(e instanceof EnvelopeRefused ? e.message : 'something went wrong in this browser.')
      focusNext('the Sign button')
    }
    setStep('writing')
  }

  const ask = () => {
    setFailed(undefined)
    setStep('asking')
  }

  const cancel = () => {
    focusNext('the Sign button')
    setStep('writing')
  }

  return (
    <>
      <label htmlFor="text">The text to sign</label>
      <textarea
        id="text"
        rows={5}
        value={text}
        readOnly={step !== 'writing'}
        onChange={(e) => {
          setText(e.target.value)
          setSigned(undefined)
          setFailed(undefined)
        }}
      />

      {step === 'writing' ? (
        <div className="actions">
          <button type="button" className="button" ref={signButton} disabled={!text} onClick={ask}>
            Sign
          </button>
        </div>
      ) : (
        <ConfirmQuestion
          id="confirm-question"
          confirm="Sign"
          working={step === 'signing' ? 'Signing…' : undefined}
          onConfirm={sign}
          onCancel={cancel}
        >
          Sign this as <strong>{signer.identity}</strong>?
        </ConfirmQuestion>
      )}

      {failed && (
        <p className="error" role="alert">
          Not signed: {failed}
        </p>
      )}

      {signed && (
        <SignedEnvelopeBox key={signed} signed={signed} boxRef={signedBox}>
          Signed in this browser. The text and the key were sent nowhere.
        </SignedEnvelopeBox>
      )}
    </>
  )
}
