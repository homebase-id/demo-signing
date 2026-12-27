import { useEffect, useState, type FormEvent } from 'react'
import { abandonSignIn, getIdentity, login } from './auth'

export function Login({ notice }: { notice?: string }) {
  const [typed, setTyped] = useState(() => getIdentity() ?? '')
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState<string>()
  const [notAName, setNotAName] = useState(false)

  // Back from the identity's page the browser may show this page as it was left: with the button disabled
  useEffect(() => {
    const backOnThePage = (e: PageTransitionEvent) => {
      if (!e.persisted) return
      abandonSignIn()
      setBusy(false)
    }
    window.addEventListener('pageshow', backOnThePage)
    return () => window.removeEventListener('pageshow', backOnThePage)
  }, [])

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setFailed(undefined)
    try {
      if (await login(typed)) {
        // The browser is leaving for the identity; when it never gets away, the button comes back
        setTimeout(() => setBusy(false), 10_000)
        return
      }
      setNotAName(true)
    } catch (err) {
      console.error(err)
      setFailed('Could not start the sign-in. Please try again.')
    }
    setBusy(false)
  }

  return (
    <form onSubmit={onSubmit}>
      <p>Sign in with your Homebase identity to sign. The app asks for one thing: to sign documents as you.</p>
      {(failed ?? notice) && (
        <p className="error" role="alert">
          {failed ?? notice}
        </p>
      )}
      <label htmlFor="identity">Your identity</label>
      <input
        id="identity"
        type="text"
        placeholder="you.homebase.id"
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        required
        aria-invalid={notAName}
        aria-describedby={notAName ? 'identity-problem' : undefined}
        value={typed}
        onChange={(e) => {
          setTyped(e.target.value)
          setNotAName(false)
        }}
      />
      {notAName && (
        <p id="identity-problem" className="error" role="alert">
          That is not a domain name. An identity looks like you.homebase.id.
        </p>
      )}
      <button type="submit" className="button" disabled={busy || !typed.trim()}>
        {busy ? 'Going to your identity…' : 'Sign in with Homebase'}
      </button>
    </form>
  )
}
