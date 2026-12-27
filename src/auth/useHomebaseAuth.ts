import { useCallback, useEffect, useRef, useState } from 'react'
import { finalizeLogin, forgetSignIn, getIdentity, hasCredentials, logout, verifyToken } from './auth'
import { FINALIZE_PATH } from './installRequest'
import { readSignInAnswer } from './signInAnswer'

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

    if (isFinalize) {
      const done = (signedIn: boolean, message?: string) => {
        window.history.replaceState(null, '', '/')
        if (signedIn) setState('authenticated')
        // Also a sign-in kept from before: the person asked for a new one and did not get it
        else leave(forgetSignIn, message)
      }
      const answer = readSignInAnswer(window.location.search)
      if (!answer) {
        done(false, 'The sign-in was cancelled, or the answer was incomplete.')
        return
      }
      finalizeLogin(answer)
        .then(() => done(true))
        .catch((e) => {
          console.error(e)
          done(false, 'Could not finish signing in. Please try again.')
        })
      return
    }

    if (hasCredentials()) {
      // null: the identity could not be reached. Stay signed in rather than sign out for being offline
      verifyToken().then((valid) => {
        if (valid === false) signInEnded()
        else setState('authenticated')
      })
    }
  }, [isFinalize, leave, signInEnded])

  return { state, identity: state === 'authenticated' ? getIdentity() : undefined, notice, signOut, signInEnded }
}
