import { getAppSigningKey, signEs384, type AppSigningKey } from '@homebase-id/js-lib/auth'
import { useEffect, useRef, useState } from 'react'
import { getDotYouClient, login } from '../auth/auth'
import { appPageUrl } from '../auth/installRequest'
import { envelopeAsJson, signText } from './signText'

type KeyState = { is: 'loading' } | { is: 'here'; key: AppSigningKey } | { is: 'not given' } | { is: 'failed'; message: string }

const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e))

export function SignPanel({ identity }: { identity: string }) {
  const [key, setKey] = useState<KeyState>({ is: 'loading' })

  useEffect(() => {
    let gone = false
    getAppSigningKey(getDotYouClient()).then(
      (found) => {
        if (!gone) setKey(found ? { is: 'here', key: found } : { is: 'not given' })
      },
      (e) => {
        if (!gone) setKey({ is: 'failed', message: messageOf(e) })
      },
    )
    return () => {
      gone = true
    }
  }, [identity])

  if (key.is === 'loading') return <p>Getting your signing key…</p>

  if (key.is === 'not given')
    return (
      <p>
        This app has not been given your signing key, so it cannot sign. See{' '}
        <a href={appPageUrl(identity)} target="_blank" rel="noreferrer">
          the app's page in your owner console
        </a>
        .
      </p>
    )

  if (key.is === 'failed')
    return (
      <>
        <p className="error" role="alert">
          Your signing key could not be opened: {key.message}
        </p>
        <button
          type="button"
          className="button"
          onClick={() => login(identity).catch((e) => setKey({ is: 'failed', message: messageOf(e) }))}
        >
          Sign in again
        </button>
      </>
    )

  return <SignText identity={identity} signingKey={key.key} />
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
      const envelope = await signText(text, identity, {
        publicKeyJwk: signingKey.publicKeyJwk,
        sign: (bytes) => signEs384(signingKey.privateKey, bytes),
      })
      setSigned(envelopeAsJson(envelope))
      focusNext.current = 'the signed envelope'
    } catch (e) {
      console.error(e)
      setFailed(messageOf(e))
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
