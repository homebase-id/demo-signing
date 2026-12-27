import { useCallback, useEffect, useRef, useState } from 'react'
import { finalizeLogin, getIdentity, hasCredentials, logout, verifyToken } from './auth'
import { FINALIZE_PATH } from './installRequest'
import { readSignInAnswer } from './signInAnswer'

type AuthState = 'checking' | 'anonymous' | 'authenticated' | 'finalizing'

// Finishes a sign-in the identity sent the browser back from; otherwise checks the token kept here
export function useHomebaseAuth() {
  const isFinalize = window.location.pathname === FINALIZE_PATH
  const [state, setState] = useState<AuthState>(isFinalize ? 'finalizing' : hasCredentials() ? 'checking' : 'anonymous')
  const [notice, setNotice] = useState<string>()
  const ran = useRef(false)

  useEffect(() => {
    // Once: in development React runs an effect twice, and the second finish finds the sign-in key thrown away
    if (ran.current) return
    ran.current = true

    if (isFinalize) {
      const done = (next: AuthState, message?: string) => {
        window.history.replaceState(null, '', '/')
        setNotice(message)
        setState(next)
      }
      const answer = readSignInAnswer(window.location.search)
      if (!answer) {
        done('anonymous', 'The sign-in was cancelled, or the answer was incomplete.')
        return
      }
      finalizeLogin(answer)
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

  const leave = useCallback(async (message?: string) => {
    await logout()
    setNotice(message)
    setState('anonymous')
  }, [])
  const signOut = useCallback(() => leave(), [leave])
  // The identity no longer takes the sign-in kept here
  const signInEnded = useCallback(() => leave('Your sign-in has ended. Sign in again to sign.'), [leave])

  return { state, identity: state === 'authenticated' ? getIdentity() : undefined, notice, signOut, signInEnded }
}
