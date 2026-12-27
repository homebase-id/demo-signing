import { useCallback, useEffect, useRef, useState } from 'react'
import { abandonSignIn, finishSignIn, forgetSignIn, getIdentity, hasCredentials, logout, verifyToken } from './auth'
import { FINALIZE_PATH } from './installRequest'

type AuthState = 'checking' | 'anonymous' | 'authenticated' | 'finalizing'

// Finishes a sign-in the identity sent the browser back from; otherwise checks the token kept here
export function useHomebaseAuth() {
  const isFinalize = window.location.pathname === FINALIZE_PATH
  const [state, setState] = useState<AuthState>(isFinalize ? 'finalizing' : hasCredentials() ? 'checking' : 'anonymous')
  const [notice, setNotice] = useState<string>()
  const ran = useRef(false)

  // What is kept here is forgotten before the page says signed out, so the two agree
  const leave = useCallback(async (forget: () => Promise<void>, message?: string) => {
    await forget()
    setNotice(message)
    setState('anonymous')
  }, [])
  const signOut = useCallback(() => leave(logout), [leave])
  // The identity no longer takes the sign-in kept here: there is nobody to tell
  const signInEnded = useCallback(() => leave(forgetSignIn, 'Your sign-in has ended. Sign in again to sign.'), [leave])

  useEffect(() => {
    // Once: in development React runs an effect twice, and the second finish finds the sign-in key thrown away
    if (ran.current) return
    ran.current = true

    const start = async () => {
      if (isFinalize) {
        const answer = window.location.search
        window.history.replaceState(null, '', '/')
        const end = await finishSignIn(answer)
        if (end.is === 'signed in') return setState('authenticated')
        if (end.is === 'failed') {
          setNotice(end.notice)
          return setState('anonymous')
        }
      } else {
        abandonSignIn()
      }

      // The sign-in kept here; null: the identity could not be reached, and offline is no reason to sign out
      const valid = hasCredentials() ? await verifyToken() : undefined
      if (valid === false) signInEnded()
      else setState(valid === undefined ? 'anonymous' : 'authenticated')
    }
    start()
  }, [isFinalize, signInEnded])

  return { state, identity: state === 'authenticated' ? getIdentity() : undefined, notice, signOut, signInEnded }
}
