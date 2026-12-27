import { useState, type FormEvent } from 'react'
import { getIdentity, login } from './auth'

export function Login({ error }: { error?: string }) {
  const [typed, setTyped] = useState(getIdentity() ?? '')
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState<string>()

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setFailed(undefined)
    try {
      await login(typed)
    } catch (err) {
      console.error(err)
      setFailed('Could not start the sign-in. Please try again.')
      setBusy(false)
    }
  }

  return (
    <form onSubmit={onSubmit}>
      <p>Sign in with your Homebase identity to sign. The app asks for one thing: to sign documents as you.</p>
      {(failed ?? error) && (
        <p className="error" role="alert">
          {failed ?? error}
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
        value={typed}
        onChange={(e) => setTyped(e.target.value)}
      />
      <button type="submit" className="button" disabled={busy || !typed.trim()}>
        {busy ? 'Going to your identity…' : 'Sign in with Homebase'}
      </button>
    </form>
  )
}
