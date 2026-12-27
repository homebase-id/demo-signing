import { NotTheirSignIn } from '../auth/auth'

// What the identity's server said when it refused: its own words when it sent any, and the status
export function refusalOf(error: unknown): string | undefined {
  const response = (error as { response?: { status?: unknown; data?: unknown } } | null)?.response
  if (typeof response?.status !== 'number') return undefined

  const title = (response.data as { title?: unknown } | null)?.title
  return typeof title === 'string' && title ? `${title} (${response.status})` : `status ${response.status}`
}

// A line for the person: what was asked, and the refusal as the server put it. Anything else is for the console
export function failureInWords(asked: string, identity: string, error: unknown): string {
  const refusal = refusalOf(error)
  return refusal ? `${asked}. ${identity} refused: ${refusal}` : `${asked}. Something went wrong in this browser, or ${identity} was not reached.`
}

// The line to show; none when the sign-in was no longer theirs, which ends it instead
export function failureToShow(asked: string, identity: string, error: unknown, onSignInEnded: () => void): string | undefined {
  if (error instanceof NotTheirSignIn) {
    onSignInEnded()
    return undefined
  }
  console.error(error)
  return failureInWords(asked, identity, error)
}
