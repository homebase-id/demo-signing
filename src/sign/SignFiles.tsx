import { signEs384, type AppSigningKey } from '@homebase-id/js-lib/auth'
import { useState } from 'react'
import { clientFor, NotTheirSignIn } from '../auth/auth'
import { EnvelopeRefused } from '../envelope'
import { maxBytesTogether, maxFiles, sizeInWords, whyNotThese } from '../files/chosenFiles'
import { storeSigning } from '../files/drive'
import { failureInWords } from '../files/refusal'
import { SignedEnvelopeBox } from './SignedEnvelopeBox'
import { signAndStore, stepInWords, type SigningStep } from './signFiles'
import { envelopeAsJson } from './signText'

type Props = { identity: string; signingKey: AppSigningKey; onSignInEnded: () => void; onStored: () => void }

export function SignFiles({ identity, signingKey, onSignInEnded, onStored }: Props) {
  const [files, setFiles] = useState<File[]>([])
  const [step, setStep] = useState<'choosing' | 'asking' | SigningStep>('choosing')
  const [signed, setSigned] = useState<string>()
  const [failed, setFailed] = useState<string>()

  const problem = whyNotThese(files)

  const sign = async () => {
    try {
      const signer = {
        identity,
        publicKeyJwk: signingKey.publicKeyJwk,
        sign: (bytes: Uint8Array) => signEs384(signingKey.privateKey, bytes),
      }
      const envelope = await signAndStore(files, signer, (upload) => storeSigning(clientFor(identity), upload), setStep)
      setSigned(envelopeAsJson(envelope))
      onStored()
    } catch (e) {
      if (e instanceof NotTheirSignIn) return onSignInEnded()
      console.error(e)
      // The envelope's refusals are written to be shown; of the identity's, its own words; anything else is for the console
      setFailed(e instanceof EnvelopeRefused ? `Not signed: ${e.message}` : failureInWords('Not stored', identity, e))
    }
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
      {files.length > 0 && (
        <ul className="files">
          {files.map((file, i) => (
            <li key={i}>
              <span className="who">{file.name}</span>, {sizeInWords(file.size)}
            </li>
          ))}
        </ul>
      )}

      {problem && <p className="error">{problem}</p>}

      {step === 'choosing' && files.length > 0 && !problem && (
        <div className="actions">
          <button
            type="button"
            className="button"
            onClick={() => {
              setFailed(undefined)
              setStep('asking')
            }}
          >
            Sign and store
          </button>
        </div>
      )}
      {step === 'asking' && (
        <div className="confirm" role="group" aria-labelledby="confirm-files-question">
          <p id="confirm-files-question">
            Sign these files as <strong>{identity}</strong>?
          </p>
          <div className="actions">
            <button type="button" className="button" autoFocus onClick={sign}>
              Sign and store
            </button>
            <button type="button" className="button plain" onClick={() => setStep('choosing')}>
              Cancel
            </button>
          </div>
        </div>
      )}
      {typeof step !== 'string' && <p role="status">{stepInWords(step, identity)}</p>}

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
          <SignedEnvelopeBox key={signed} signed={signed}>
            Signed in this browser. The files were sent to your identity encrypted; the signing key was sent nowhere.
          </SignedEnvelopeBox>
        </>
      )}
    </>
  )
}
