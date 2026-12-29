import { useEffect, useRef, useState } from 'react'
import { EnvelopeRefused, type Signer } from '../envelope'
import { Button } from '../ui/Button'
import { Dialog } from '../ui/Dialog'
import { SignedEnvelopeBox } from './SignedEnvelopeBox'
import { envelopeAsJson, signText } from './signText'

export function SignTextPanel({ signer }: { signer: Signer }) {
  const [text, setText] = useState('')
  const [step, setStep] = useState<'writing' | 'asking' | 'signing'>('writing')
  const [signed, setSigned] = useState<string>()
  const [failed, setFailed] = useState<string>()

  // What came of it is where the reader goes on
  const signedBox = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    if (signed) signedBox.current?.focus()
  }, [signed])

  const sign = async () => {
    setStep('signing')
    try {
      setSigned(envelopeAsJson(await signText(text, signer)))
    } catch (e) {
      console.error(e)
      // The envelope's refusals are written to be shown; anything else is for the console
      setFailed(e instanceof EnvelopeRefused ? e.message : 'something went wrong in this browser.')
    }
    setStep('writing')
  }

  const ask = () => {
    setFailed(undefined)
    setStep('asking')
  }

  const cancel = () => setStep('writing')

  return (
    <>
      <div className="field">
        <label htmlFor="text">The text to sign</label>
        <textarea
          id="text"
          rows={5}
          value={text}
          onChange={(e) => {
            setText(e.target.value)
            setSigned(undefined)
            setFailed(undefined)
          }}
        />
      </div>
      <div className="actions">
        <Button disabled={!text} onClick={ask}>
          Sign
        </Button>
      </div>

      {step !== 'writing' && (
        <Dialog
          title="Sign this text?"
          dismissible={step === 'asking'}
          onDismiss={cancel}
          buttons={
            <>
              <Button kind="text" disabled={step === 'signing'} onClick={cancel}>
                Cancel
              </Button>
              <Button kind="text" busy={step === 'signing'} busyLabel="Signing…" onClick={sign}>
                Sign
              </Button>
            </>
          }
        >
          <p>
            Sign this as <strong>{signer.identity}</strong>?
          </p>
        </Dialog>
      )}

      {failed && (
        <p className="bad" role="alert">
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
