import { useCallback, useEffect, useRef, useState } from 'react'
import { forgetRefused, logout, signInKept, startUp, type Shown } from './auth'
import { FINALIZE_PATH } from './installRequest'

// A page that could disagree with what is kept in the browser starts again from it, and repairs nothing in place
const reload = () => window.location.reload()

// What the page shows comes from storage, read once when the page loads; nothing is shown while that is under way
export function useHomebaseAuth() {
  const [shown, setShown] = useState<Shown>()
  const started = useRef(false)

  useEffect(() => {
    // Once: in development React runs an effect twice, and the second run finds the sign-in key thrown away
    if (started.current) return
    started.current = true

    const { pathname, search } = window.location
    if (pathname === FINALIZE_PATH) window.history.replaceState(null, '', '/')
    startUp(pathname, search).then(setShown)
  }, [])

  useEffect(() => {
    const kept = signInKept()
    // An earlier copy of the page, brought back by Back or Forward
    const broughtBack = (e: PageTransitionEvent) => e.persisted && reload()
    // Another tab signed out, or in as somebody else
    const keptChanged = () => shown && kept !== signInKept() && reload()

    window.addEventListener('pageshow', broughtBack)
    window.addEventListener('storage', keptChanged)
    return () => {
      window.removeEventListener('pageshow', broughtBack)
      window.removeEventListener('storage', keptChanged)
    }
  }, [shown])

  const identity = shown?.identity
  const signOut = useCallback(() => logout().then(() => setShown({})), [])
  // The identity refused the token, or the key that was got is not this identity's
  const onSignInEnded = useCallback(async () => {
    const ended = identity && (await forgetRefused(identity))
    if (ended) setShown(ended)
    else reload()
  }, [identity])

  return { starting: !shown, identity, notice: shown?.notice, signOut, onSignInEnded }
}
