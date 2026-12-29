import { useEffect, useState } from 'react'
import './App.css'
import { Login } from './auth/Login'
import { useHomebaseAuth } from './auth/useHomebaseAuth'
import { CheckPanel } from './check/CheckPanel'
import { SignedFiles } from './check/SignedFiles'
import { enrolConnections } from './connections/enrol'
import { SignPanel } from './sign/SignPanel'

function App() {
  const auth = useHomebaseAuth()
  const [stored, setStored] = useState(0)

  useEffect(() => {
    if (auth.identity) enrolConnections(auth.identity)
  }, [auth.identity])

  return (
    <>
      <header className="app-header">
        <h1>Signing demo</h1>
        {auth.identity && (
          <div className="identity">
            <span className="identity-id">{auth.identity}</span>
            <button type="button" className="button plain" onClick={auth.signOut}>
              Sign out
            </button>
          </div>
        )}
      </header>
      <p className="intro">
        Sign a text or files with your Homebase identity's signing key, and check a signed envelope somebody gives you.
        Signing and checking happen in this browser; the files you sign are then stored in your identity, encrypted.
      </p>

      <main>
        <section aria-labelledby="sign-heading">
          <h2 id="sign-heading">Sign a text</h2>
          {auth.notice && (
            <p className="error" role="alert">
              {auth.notice}
            </p>
          )}
          {auth.starting ? (
            <p>Loading…</p>
          ) : auth.identity ? (
            <SignPanel
              identity={auth.identity}
              onSignInEnded={auth.onSignInEnded}
              onSignOut={auth.signOut}
              onStored={() => setStored((count) => count + 1)}
            />
          ) : (
            <Login />
          )}
        </section>

        <section aria-labelledby="check-heading">
          <h2 id="check-heading">Check a signed envelope</h2>
          <CheckPanel />
          {auth.identity && <SignedFiles identity={auth.identity} stored={stored} onSignInEnded={auth.onSignInEnded} />}
        </section>
      </main>
    </>
  )
}

export default App
