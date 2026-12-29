import { getAppSigningKey, signEs384, type AppSigningKey } from '@homebase-id/js-lib/auth'
import { useEffect, useState, type ReactNode } from 'react'
import { getDotYouClient, isSignedInAs } from '../auth/auth'
import { appPageUrl } from '../auth/installRequest'
import type { Signer } from '../envelope'
import { loadSigningKey, type SigningKeyLoad } from './loadSigningKey'

// The children are what needs the identity's signing key; without it this says why there is none, and what to do
type Props = { identity: string; onSignInEnded: () => void; onSignOut: () => void; children: (signer: Signer) => ReactNode }

export function WithSigner({ identity, onSignInEnded, onSignOut, children }: Props) {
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
  return children({ identity, publicKeyJwk: key.publicKeyJwk, sign: (bytes) => signEs384(key.privateKey, bytes) })
}
