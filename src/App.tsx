import './App.css'
import { Login } from './auth/Login'
import { useHomebaseAuth } from './auth/useHomebaseAuth'
import { CheckPanel } from './check/CheckPanel'
import { SignPanel } from './sign/SignPanel'

function App() {
  const auth = useHomebaseAuth()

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
        Sign a text with your Homebase identity's signing key, and check a signed envelope somebody gives you. It all
        happens in this browser.
      </p>

      <main>
        <section aria-labelledby="sign-heading">
          <h2 id="sign-heading">Sign a text</h2>
          {auth.state === 'finalizing' && <p>Finishing the sign-in…</p>}
          {auth.state === 'checking' && <p>Loading…</p>}
          {auth.state === 'anonymous' && <Login notice={auth.notice} />}
          {auth.identity && <SignPanel identity={auth.identity} onSignInEnded={auth.signInEnded} />}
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
