import { useState, type FormEvent } from 'react'
import { getIdentity, login } from './auth'

const problems = {
  'not a domain name': 'That is not a domain name. An identity looks like you.homebase.id.',
  'nothing kept': 'Signing in needs this site to be allowed to store data in your browser.',
  failed: 'Could not start the sign-in. Please try again.',
}

export function Login() {
  const [typed, setTyped] = useState(() => getIdentity() ?? '')
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<keyof typeof problems>()

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    const stayed = await login(typed).catch((err) => {
      console.error(err)
      return 'failed' as const
    })
    setProblem(stayed)
    // The browser is leaving for the identity; when it never gets away, the button comes back
    setTimeout(() => setBusy(false), stayed ? 0 : 10_000)
  }

  return (
    <form onSubmit={onSubmit}>
      <p>
        Send a contract to the people who have to sign it, and read the ones you are sent. Sign in with your Homebase
        identity to begin. The app asks to sign documents as you, to see who you are connected to and to send to them. It
        also asks for a drive of its own for your contracts, where your connections can leave one for you.
      </p>
      <label htmlFor="identity">Your identity</label>
      <input
        id="identity"
        type="text"
        placeholder="you.homebase.id"
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        required
        aria-invalid={problem === 'not a domain name'}
        aria-describedby={problem ? 'identity-problem' : undefined}
        value={typed}
        onChange={(e) => {
          setTyped(e.target.value)
          setProblem(undefined)
        }}
      />
      {problem && (
        <p id="identity-problem" className="error" role="alert">
          {problems[problem]}
        </p>
      )}
      <button type="submit" className="button" disabled={busy || !typed.trim()}>
        {busy ? 'Going to your identity…' : 'Sign in with Homebase'}
      </button>
    </form>
  )
}
