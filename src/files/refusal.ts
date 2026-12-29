import { NotTheirSignIn } from '../auth/auth'
import { EnvelopeRefused } from '../envelope'
import { oneLine } from '../people/name'
import type { StoredDocument } from './documentsFile'

// js-lib gives nothing for a read that failed and keeps the reason, so whether the identity refused is not known here
export class NothingGiven extends Error {}

// Only a sign-in brings one
export class NoDriveKey extends Error {}

// The contract is another version than the one that was read: another tab or device changed it
export class ContractChanged extends Error {}

// It was not done, and why is no failure. The message is a sentence for the person
export class NotDone extends Error {}

// More than this app lets anybody send: it is not read
export class TooLarge extends EnvelopeRefused {}

// What came under a document's name is not what the envelope holds for it
export class NotTheDocument extends NotDone {
  readonly file: StoredDocument
  constructor(file: StoredDocument) {
    super(`The file ${oneLine(file.name)} is not the one the contract names.`)
    this.file = file
  }
}

const statusOf = (error: unknown) => (error as { response?: { status?: unknown } } | null)?.response?.status

// What the identity's server said when it refused: its own words when it sent any, and the status
export function refusalOf(error: unknown): string | undefined {
  const status = statusOf(error)
  if (typeof status !== 'number') return undefined

  const title = (error as { response: { data?: { title?: unknown } | null } }).response.data?.title
  return typeof title === 'string' && title ? `${title} (${status})` : `status ${status}`
}

// A line for the person: what was asked, and the refusal as the server put it. Anything else is for the console
export function failureInWords(asked: string, identity: string, error: unknown): string {
  if (error instanceof NoDriveKey) return `${asked}. This browser does not hold the key to your contracts. Sign out and sign in again.`
  if (error instanceof NothingGiven) return `${asked}. ${identity} gave nothing: it refused, or what was asked for is gone.`
  if (error instanceof ContractChanged) return `${asked}. The contract was changed in the meantime. Load this page again to see it as it is now.`
  if (error instanceof NotDone || error instanceof EnvelopeRefused) return `${asked}. ${error.message}`
  const refusal = refusalOf(error)
  return refusal ? `${asked}. ${identity} refused: ${refusal}` : `${asked}. Something went wrong in this browser, or ${identity} was not reached.`
}

// The line to show; none when the sign-in is over, which ends it instead: it is no longer theirs, or the identity
// no longer takes its token (401). A 403 is a refusal of what was asked, and is shown
export function failureToShow(asked: string, identity: string, error: unknown, onSignInEnded: () => void): string | undefined {
  if (error instanceof NotTheirSignIn || statusOf(error) === 401) {
    onSignInEnded()
    return undefined
  }
  console.error(error)
  return failureInWords(asked, identity, error)
}
