import { useCallback, useEffect, useRef, useState } from 'react'
import { forgetRefused, logout, startUp, type Shown } from './auth'
import { FINALIZE_PATH } from './installRequest'

// A page brought back by Back or Forward, or one that finds its sign-in gone, starts again from what is kept
const reload = () => window.location.reload()

// What the page shows comes from storage, read once when the page loads; nothing is shown while that is under way
export function useHomebaseAuth() {
  const [shown, setShown] = useState<Shown>()
  const started = useRef(false)

  useEffect(() => {
    // An earlier copy of the page, brought back by Back or Forward
    const broughtBack = (e: PageTransitionEvent) => e.persisted && reload()
    window.addEventListener('pageshow', broughtBack)

    // Once: in development React runs an effect twice, and the second run finds the sign-in key thrown away
    if (!started.current) {
      started.current = true
      const { pathname, search } = window.location
      if (pathname === FINALIZE_PATH) window.history.replaceState(null, '', import.meta.env.BASE_URL)
      startUp(pathname, search).then(setShown)
    }
    return () => window.removeEventListener('pageshow', broughtBack)
  }, [])

  const identity = shown?.identity ?? ''
  // Nothing was done: storage no longer holds the sign-in of the identity on the screen
  const leave = useCallback((now?: Shown) => (now ? setShown(now) : reload()), [])
  const signOut = () => logout(identity).then(leave)
  // The identity refused the token, or the key that was got is not this identity's
  const onSignInEnded = useCallback(() => forgetRefused(identity).then(leave), [identity, leave])

  return { starting: !shown, identity: shown?.identity, notice: shown?.notice, signOut, onSignInEnded }
}
