import { getPublicSigningKey } from '@homebase-id/js-lib/auth'
import { useEffect, useState } from 'react'
import { clientFor, NotTheirSignIn } from '../auth/auth'
import { sizeInWords } from '../files/chosenFiles'
import { listSignings, rangeReader, readEnvelope } from '../files/drive'
import { failureInWords } from '../files/refusal'
import type { Signing } from '../files/storedSigning'
import { Result } from './CheckPanel'
import { checkSigning, fileAnswerInWords, type FileAnswer, type SigningCheck } from './checkSigning'

// "stored" counts the signings stored since the page loaded: the list is read again after each
type Props = { identity: string; stored: number; onSignInEnded: () => void }

// The check made last: of which signing, and what it has shown so far
type Checked = { fileId: string; check?: SigningCheck; failed?: string; done: boolean }

export function SignedFiles({ identity, stored, onSignInEnded }: Props) {
  const [list, setList] = useState<{ signings: Signing[] } | { failed: string }>()
  const [checked, setChecked] = useState<Checked>()

  useEffect(() => {
    let gone = false
    const show = (now: { signings: Signing[] } | { failed: string }) => !gone && setList(now)
    Promise.resolve()
      .then(() => listSignings(clientFor(identity)))
      .then(
        (signings) => show({ signings }),
        (e) => {
          if (e instanceof NotTheirSignIn) return onSignInEnded()
          console.error(e)
          show({ failed: failureInWords('Could not list your signed files', identity, e) })
        },
      )
    return () => {
      gone = true
    }
  }, [identity, stored, onSignInEnded])

  const check = async (signing: Signing) => {
    const fileId = signing.fileId
    // Only the check made last is shown
    const show = (now: Partial<Checked>) => setChecked((last) => (last?.fileId === fileId ? { ...last, ...now } : last))
    setChecked({ fileId, done: false })
    try {
      const client = clientFor(identity)
      const reader = { envelope: () => readEnvelope(client, fileId), rangeOf: (key: string) => rangeReader(client, fileId, key) }
      await checkSigning(signing, reader, getPublicSigningKey, (check) => show({ check }))
    } catch (e) {
      if (e instanceof NotTheirSignIn) return onSignInEnded()
      console.error(e)
      show({ failed: failureInWords('Could not check these files', identity, e) })
    }
    show({ done: true })
  }

  const busy = checked && !checked.done

  return (
    <>
      <h3>Your signed files</h3>
      {!list && <p>Loading…</p>}
      {list && 'failed' in list && <p className="error">{list.failed}</p>}
      {list && 'signings' in list && list.signings.length === 0 && <p>Nothing yet. What you sign under "Sign files" is listed here.</p>}
      {list && 'signings' in list && (
        <ul className="signings">
          {list.signings.map((signing) => (
            <li key={signing.fileId}>
              <p>Signed and stored {new Date(signing.created).toLocaleString()}</p>
              <ul className="files">
                {signing.files.map((file) => (
                  <li key={file.key}>
                    <span className="who">{file.name}</span>, {sizeInWords(file.size)}
                  </li>
                ))}
              </ul>
              <div className="actions">
                <button type="button" className="button" disabled={busy} onClick={() => check(signing)}>
                  {busy && checked.fileId === signing.fileId ? 'Checking…' : 'Check'}
                </button>
              </div>
              {checked?.fileId === signing.fileId && (
                <div className="result" aria-live="polite">
                  {checked.failed && <p className="error">{checked.failed}</p>}
                  {!checked.failed && checked.check && <CheckOfSigning check={checked.check} />}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </>
  )
}

// No colour while a file is not read yet
const answerClass = (answer: FileAnswer) => (answer.is === 'waiting' ? undefined : answer.is === 'held' ? 'good' : 'bad')

function CheckOfSigning({ check }: { check: SigningCheck }) {
  return (
    <>
      <ul>
        {check.files.map((file, i) => (
          <li key={i}>
            <span className="who">{file.name}</span>{' '}
            <span className={answerClass(file.answer)}>{fileAnswerInWords(file.answer, check.envelope)}</span>
          </li>
        ))}
      </ul>
      {check.envelope && <Result result={check.envelope} />}
    </>
  )
}
