import { getAppSigningKey, signEs384, type AppSigningKey } from '@homebase-id/js-lib/auth'
import { useEffect, useRef, useState } from 'react'
import { getDotYouClient, isSignedInAs, login } from '../auth/auth'
import { appPageUrl } from '../auth/installRequest'
import { EnvelopeRefused } from '../envelope'
import { loadSigningKey, type SigningKeyLoad } from './loadSigningKey'
import { envelopeAsJson, signText } from './signText'

export function SignPanel({ identity, onSignInEnded }: { identity: string; onSignInEnded: () => void }) {
  const [load, setLoad] = useState<SigningKeyLoad<AppSigningKey>>()
  const [attempt, setAttempt] = useState(0)
  const [signInFailed, setSignInFailed] = useState(false)

  const signInAgain = async () => {
    setSignInFailed(false)
    try {
      if (await login(identity)) return
    } catch (e) {
      console.error(e)
    }
    setSignInFailed(true)
  }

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
        {signInFailed && (
          <p className="error" role="alert">
            Could not start the sign-in. Sign out, then sign in again.
          </p>
        )}
        <button type="button" className="button" onClick={signInAgain}>
          Sign in again
        </button>
      </>
    )

  return <SignText identity={identity} signingKey={load.key} />
}

function SignText({ identity, signingKey }: { identity: string; signingKey: AppSigningKey }) {
  const [text, setText] = useState('')
  const [step, setStep] = useState<'writing' | 'asking' | 'signing'>('writing')
  const [signed, setSigned] = useState<string>()
  const [failed, setFailed] = useState<string>()
  const [copied, setCopied] = useState<string>()
  const signButton = useRef<HTMLButtonElement>(null)
  const signedBox = useRef<HTMLTextAreaElement>(null)
  const focusNext = useRef<'the Sign button' | 'the signed envelope'>(undefined)

  // The question goes away with the button that had the focus: put it where the reader goes on
  useEffect(() => {
    if (step !== 'writing' || !focusNext.current) return
    ;(focusNext.current === 'the signed envelope' ? signedBox : signButton).current?.focus()
    focusNext.current = undefined
  }, [step])

  const sign = async () => {
    setStep('signing')
    try {
      const envelope = await signText(text, {
        identity,
        publicKeyJwk: signingKey.publicKeyJwk,
        sign: (bytes) => signEs384(signingKey.privateKey, bytes),
      })
      setSigned(envelopeAsJson(envelope))
      setCopied(undefined)
      focusNext.current = 'the signed envelope'
    } catch (e) {
      console.error(e)
      // The envelope's refusals are written to be shown; anything else is for the console
      setFailed(e instanceof EnvelopeRefused ? e.message : 'something went wrong in this browser.')
      focusNext.current = 'the Sign button'
    }
    setStep('writing')
  }

  const ask = () => {
    setFailed(undefined)
    setStep('asking')
  }

  const cancel = () => {
    focusNext.current = 'the Sign button'
    setStep('writing')
  }

  const copy = () =>
    navigator.clipboard.writeText(signed ?? '').then(
      () => setCopied('Copied.'),
      () => setCopied('Could not copy: select the text and copy it.'),
    )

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
          setCopied(undefined)
        }}
      />

      {step === 'writing' ? (
        <div className="actions">
          <button type="button" className="button" ref={signButton} disabled={!text} onClick={ask}>
            Sign
          </button>
        </div>
      ) : (
        <div className="confirm" role="group" aria-labelledby="confirm-question">
          <p id="confirm-question">
            Sign this as <strong>{identity}</strong>?
          </p>
          <div className="actions">
            <button type="button" className="button" autoFocus disabled={step === 'signing'} onClick={sign}>
              {step === 'signing' ? 'Signing…' : 'Sign'}
            </button>
            <button type="button" className="button plain" disabled={step === 'signing'} onClick={cancel}>
              Cancel
            </button>
          </div>
        </div>
      )}

      {failed && (
        <p className="error" role="alert">
          Not signed: {failed}
        </p>
      )}

      {signed && (
        <>
          <label htmlFor="signed">The signed envelope</label>
          <textarea id="signed" className="envelope" rows={14} readOnly value={signed} ref={signedBox} />
          <div className="actions">
            <button type="button" className="button" onClick={copy}>
              Copy
            </button>
            <a
              className="button"
              download="signed-envelope.json"
              href={`data:application/json;charset=utf-8,${encodeURIComponent(signed)}`}
            >
              Download
            </a>
            <span role="status">{copied}</span>
          </div>
          <p className="note">Signed in this browser. The text and the key were sent nowhere.</p>
        </>
      )}
    </>
  )
}
