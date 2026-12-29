import { useEffect, useRef } from 'react'
import './App.css'
import { Login } from './auth/Login'
import { useHomebaseAuth } from './auth/useHomebaseAuth'
import { enrolConnections } from './connections/enrol'
import { Contracts } from './contracts/Contracts'
import { Tools } from './Tools'
import { linkTo, pageOf, useHash } from './usePage'

function App() {
  const auth = useHomebaseAuth()
  const hash = useHash()
  const page = pageOf(hash)
  const main = useRef<HTMLElement>(null)
  const lastHash = useRef(hash)

  useEffect(() => {
    if (auth.identity) enrolConnections(auth.identity)
  }, [auth.identity])

  // Another page took away what had the focus: go on at its top
  useEffect(() => {
    if (lastHash.current === hash) return
    lastHash.current = hash
    if (document.activeElement === document.body) main.current?.focus()
  }, [hash])

  return (
    <>
      <header className="app-header">
        <h1>Signing demo</h1>
        <nav>
          <a href={linkTo.contracts} aria-current={page.is === 'tools' ? undefined : 'page'}>
            Contracts
          </a>
          <a href={linkTo.tools} aria-current={page.is === 'tools' ? 'page' : undefined}>
            Tools
          </a>
        </nav>
        {auth.identity && (
          <div className="identity">
            <span className="identity-id">{auth.identity}</span>
            <button type="button" className="button plain" onClick={auth.signOut}>
              Sign out
            </button>
          </div>
        )}
      </header>

      <main ref={main} tabIndex={-1}>
        {auth.notice && (
          <p className="error" role="alert">
            {auth.notice}
          </p>
        )}
        {page.is === 'tools' ? (
          <Tools identity={auth.identity} onSignInEnded={auth.onSignInEnded} onSignOut={auth.signOut} />
        ) : auth.starting ? (
          <p>Loading…</p>
        ) : auth.identity ? (
          <Contracts page={page} identity={auth.identity} onSignInEnded={auth.onSignInEnded} onSignOut={auth.signOut} />
        ) : (
          <section>
            <h2>Contracts signed with your Homebase identity</h2>
            <Login />
          </section>
        )}
      </main>
    </>
  )
}

export default App
