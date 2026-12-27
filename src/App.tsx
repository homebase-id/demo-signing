import { useEffect, useRef, useState } from 'react'
import './App.css'
import { finalizeLogin, getIdentity, hasCredentials, logout, verifyToken } from './auth/auth'
import { FINALIZE_PATH } from './auth/installRequest'
import { Login } from './auth/Login'
import { CheckPanel } from './check/CheckPanel'
import { SignPanel } from './sign/SignPanel'

type AuthState = 'checking' | 'anonymous' | 'authenticated' | 'finalizing'

// Finishes a sign-in the identity sent the browser back from; otherwise checks the token kept here
function useHomebaseAuth() {
  const isFinalize = window.location.pathname === FINALIZE_PATH
  const [state, setState] = useState<AuthState>(isFinalize ? 'finalizing' : hasCredentials() ? 'checking' : 'anonymous')
  const [error, setError] = useState<string>()
  const ran = useRef(false)

  useEffect(() => {
    if (ran.current) return
    ran.current = true

    if (isFinalize) {
      const query = new URLSearchParams(window.location.search)
      const identity = query.get('identity')
      const publicKey = query.get('public_key')
      const salt = query.get('salt')
      const done = (next: AuthState, message?: string) => {
        window.history.replaceState(null, '', '/')
        setError(message)
        setState(next)
      }
      if (!identity || !publicKey || !salt) {
        done('anonymous', 'The sign-in was cancelled, or the answer was incomplete.')
        return
      }
      finalizeLogin(identity, publicKey, salt)
        .then(() => done('authenticated'))
        .catch((e) => {
          console.error(e)
          done('anonymous', 'Could not finish signing in. Please try again.')
        })
      return
    }

    if (hasCredentials()) {
      // null: the identity could not be reached. Stay signed in rather than sign out for being offline
      verifyToken().then((valid) => setState(valid === false ? 'anonymous' : 'authenticated'))
    }
  }, [isFinalize])

  const signOut = async () => {
    await logout()
    setState('anonymous')
  }

  return { state, error, signOut }
}

function App() {
  const auth = useHomebaseAuth()
  const identity = auth.state === 'authenticated' ? getIdentity() : undefined

  return (
    <>
      <header className="app-header">
        <h1>Signing demo</h1>
        {identity && (
          <div className="identity">
            <span className="identity-id">{identity}</span>
            <button type="button" className="button plain" onClick={auth.signOut}>
              Sign out
            </button>
          </div>
        )}
      </header>
      <p className="intro">
        Sign a text with your Homebase identity's signing key, and check a signed envelope somebody gives you. It all
        happens in this browser.
      </p>

      <main>
        <section aria-labelledby="sign-heading">
          <h2 id="sign-heading">Sign a text</h2>
          {auth.state === 'finalizing' && <p>Finishing the sign-in…</p>}
          {auth.state === 'checking' && <p>Loading…</p>}
          {auth.state === 'anonymous' && <Login error={auth.error} />}
          {identity && <SignPanel identity={identity} />}
        </section>

        <section aria-labelledby="check-heading">
          <h2 id="check-heading">Check a signed envelope</h2>
          <CheckPanel />
        </section>
      </main>
    </>
  )
}

export default App
