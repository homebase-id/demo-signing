import { useState } from 'react'
import { clientFor } from '../auth/auth'
import { EnvelopeRefused, type Signer } from '../envelope'
import { maxBytesTogether, maxFiles, sizeInWords, whyNotThese } from '../files/chosenFiles'
import { assertDriveKey, storeSigning } from '../files/drive'
import { FileList } from '../files/FileList'
import { failureToShow } from '../files/refusal'
import { ConfirmQuestion } from './ConfirmQuestion'
import { SignedEnvelopeBox } from './SignedEnvelopeBox'
import { signAndStore, stepInWords, type SigningStep } from './signFiles'
import { envelopeAsJson } from './signText'
import { useFocusAfterQuestion } from './useFocusAfterQuestion'

type Props = { signer: Signer; onSignInEnded: () => void; onStored: () => void }

export function SignFiles({ signer, onSignInEnded, onStored }: Props) {
  const identity = signer.identity
  const [files, setFiles] = useState<File[]>([])
  const [step, setStep] = useState<'choosing' | 'asking' | 'signing'>('choosing')
  const [signingStep, setSigningStep] = useState<SigningStep>()
  const [signed, setSigned] = useState<string>()
  const [failed, setFailed] = useState<string>()
  const { signButton, signedBox, focusNext } = useFocusAfterQuestion(step !== 'choosing')

  const problem = whyNotThese(files)

  const sign = async () => {
    setSigningStep(undefined)
    setStep('signing')
    try {
      // Before the work, not after it: the files may be 500 MB. The sign-in first: when it ended, the key went with it
      clientFor(identity)
      await assertDriveKey()
      const envelope = await signAndStore(files, signer, (upload) => storeSigning(clientFor(identity), upload), setSigningStep)
      setSigned(envelopeAsJson(envelope))
      onStored()
      focusNext('the signed envelope')
    } catch (e) {
      const line = failureToShow('Not stored', identity, e, onSignInEnded)
      if (line === undefined) return
      // The envelope's refusals are written to be shown
      setFailed(e instanceof EnvelopeRefused ? `Not signed: ${e.message}` : line)
      focusNext('the Sign button')
    }
    setStep('choosing')
  }

  const ask = () => {
    setFailed(undefined)
    setSigned(undefined)
    setStep('asking')
  }

  const cancel = () => {
    focusNext('the Sign button')
    setStep('choosing')
  }

  return (
    <>
      <h3>Sign files</h3>
      <p>
        Choose up to {maxFiles} files, {sizeInWords(maxBytesTogether)} together at most. They are signed in this browser, and
        then stored in your identity, encrypted, with their signed envelope.
      </p>
      <label htmlFor="files">The files to sign</label>
      <input
        id="files"
        type="file"
        multiple
        disabled={step !== 'choosing'}
        onChange={(e) => {
          setFiles(Array.from(e.target.files ?? []))
          setSigned(undefined)
          setFailed(undefined)
        }}
      />
      {files.length > 0 && <FileList files={files} />}

      {problem && <p className="error">{problem}</p>}

      {step === 'choosing' && files.length > 0 && !problem && (
        <div className="actions">
          <button type="button" className="button" ref={signButton} onClick={ask}>
            Sign and store
          </button>
        </div>
      )}
      {step === 'asking' && (
        <ConfirmQuestion id="confirm-files-question" confirm="Sign and store" onConfirm={sign} onCancel={cancel}>
          Sign these files as <strong>{identity}</strong>?
        </ConfirmQuestion>
      )}
      {step === 'signing' && signingStep && <p role="status">{stepInWords(signingStep, identity)}</p>}

      {failed && (
        <p className="error" role="alert">
          {failed}
        </p>
      )}

      {signed && (
        <>
          <p>
            <strong className="good">Stored.</strong> The files are stored in {identity}, with this envelope.
          </p>
          <SignedEnvelopeBox key={signed} signed={signed} boxRef={signedBox}>
            Signed in this browser. The files were sent to your identity encrypted; the signing key was sent nowhere.
          </SignedEnvelopeBox>
        </>
      )}
    </>
  )
}
