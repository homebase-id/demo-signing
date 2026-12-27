import { getAppSigningKey, signEs384, type AppSigningKey } from '@homebase-id/js-lib/auth'
import { useEffect, useState } from 'react'
import { getDotYouClient, isSignedInAs } from '../auth/auth'
import { appPageUrl } from '../auth/installRequest'
import { EnvelopeRefused, type Signer } from '../envelope'
import { ConfirmQuestion } from './ConfirmQuestion'
import { loadSigningKey, type SigningKeyLoad } from './loadSigningKey'
import { SignedEnvelopeBox } from './SignedEnvelopeBox'
import { SignFiles } from './SignFiles'
import { envelopeAsJson, signText } from './signText'
import { useFocusAfterQuestion } from './useFocusAfterQuestion'

type Props = { identity: string; onSignInEnded: () => void; onSignOut: () => void; onStored: () => void }

export function SignPanel({ identity, onSignInEnded, onSignOut, onStored }: Props) {
  const [load, setLoad] = useState<SigningKeyLoad<AppSigningKey>>()
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let gone = false
    loadSigningKey(() => getAppSigningKey(getDotYouClient()), () => isSignedInAs(identity)).then((loaded) => {
      if (gone) return
      if (loaded.is === 'signed out') onSignInEnded()
      else setLoad(loaded)
    })
    return () => {
      gone = true
    }
  }, [identity, attempt, onSignInEnded])

  if (!load || load.is === 'signed out') return <p>Getting your signing key…</p>

  const tryAgain = (
    <button
      type="button"
      className="button"
      onClick={() => {
        setLoad(undefined)
        setAttempt(attempt + 1)
      }}
    >
      Try again
    </button>
  )

  if (load.is === 'not given')
    return (
      <>
        <p>
          This app has not been given your signing key, so it cannot sign. See{' '}
          <a href={appPageUrl(identity)} target="_blank" rel="noreferrer">
            the app's page in your owner console
          </a>
          .
        </p>
        {tryAgain}
      </>
    )

  if (load.is === 'not reached')
    return (
      <>
        <p className="error" role="alert">
          Could not reach {identity} to get your signing key. Check your connection and try again.
        </p>
        {tryAgain}
      </>
    )

  if (load.is === 'not opened')
    return (
      <>
        <p className="error" role="alert">
          Your signing key cannot be opened in this browser. Signing in again usually puts that right.
        </p>
        <button type="button" className="button" onClick={onSignOut}>
          Sign out and sign in again
        </button>
      </>
    )

  const key = load.key
  const signer: Signer = { identity, publicKeyJwk: key.publicKeyJwk, sign: (bytes) => signEs384(key.privateKey, bytes) }

  return (
    <>
      <SignText signer={signer} />
      <SignFiles signer={signer} onSignInEnded={onSignInEnded} onStored={onStored} />
    </>
  )
}

function SignText({ signer }: { signer: Signer }) {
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
