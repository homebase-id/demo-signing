import { useEffect, useRef } from 'react'
import './App.css'
import { Login } from './auth/Login'
import { useHomebaseAuth } from './auth/useHomebaseAuth'
import { enrolConnections } from './connections/enrol'
import { Contracts } from './contracts/Contracts'
import { Demo } from './Demo'
import { Avatar } from './people/Avatar'
import { Person } from './people/Person'
import { Boundary } from './ui/Boundary'
import { Spinner } from './ui/Icon'
import { Menu } from './ui/Menu'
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
    window.scrollTo(0, 0)
    if (document.activeElement === document.body) main.current?.focus()
  }, [hash])

  // A contract that is opened, and one being made, have the whole window and a bar of their own
  const ownBar = !!auth.identity && (page.is === 'contract' || page.is === 'new')

  return (
    <>
      {!ownBar && (
        <header className="bar shell-bar">
          <span className="app-name">Signing demo</span>
          <nav>
            <a href={linkTo.contracts} aria-current={page.is === 'demo' ? undefined : 'page'}>
              Contracts
            </a>
            <a href={linkTo.demo} aria-current={page.is === 'demo' ? 'page' : undefined}>
              Demo
            </a>
          </nav>
          {auth.identity && (
            <Menu
              label="Your account"
              button={<Avatar odinId={auth.identity} size={32} />}
              head={<Person odinId={auth.identity} />}
              items={[{ label: 'Sign out', icon: 'logout', onSelect: auth.signOut }]}
            />
          )}
        </header>
      )}

      <main ref={main} tabIndex={-1}>
        {auth.notice && (
          <p className="notice bad page" role="alert">
            {auth.notice}
          </p>
        )}
        <Boundary of={hash} link={<a href={linkTo.contracts}>Back to your contracts</a>}>
          {page.is === 'demo' ? (
            <Demo identity={auth.identity} onSignInEnded={auth.onSignInEnded} onSignOut={auth.signOut} />
          ) : auth.starting ? (
            <p className="loading">
              <Spinner size={24} /> Loading…
            </p>
          ) : auth.identity ? (
            <Contracts page={page} identity={auth.identity} onSignInEnded={auth.onSignInEnded} onSignOut={auth.signOut} />
          ) : (
            <Login />
          )}
        </Boundary>
      </main>
    </>
  )
}

export default App
