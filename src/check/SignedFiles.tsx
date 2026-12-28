import { getPublicSigningKey } from '@homebase-id/js-lib/auth'
import { useEffect, useState } from 'react'
import { clientFor } from '../auth/auth'
import { listSignings, signingReader } from '../files/drive'
import { FileList } from '../files/FileList'
import { failureToShow } from '../files/refusal'
import type { Signing } from '../files/storedSigning'
import { Result } from './CheckPanel'
import { checkSigning, fileAnswerInWords, type FileAnswer, type SigningCheck } from './checkSigning'

// "stored" counts the signings stored since the page loaded: the list is read again after each
type Props = { identity: string; stored: number; onSignInEnded: () => void }

type Failed = { failed: string }
type Checked = { fileId: string; shown?: SigningCheck | Failed; done: boolean }

export function SignedFiles({ identity, stored, onSignInEnded }: Props) {
  const [list, setList] = useState<{ signings: Signing[] } | Failed>()
  const [checked, setChecked] = useState<Checked>()

  useEffect(() => {
    let gone = false
    const load = async () => {
      try {
        const signings = await listSignings(clientFor(identity))
        if (!gone) setList({ signings })
      } catch (e) {
        const failed = failureToShow('Could not list your signed files', identity, e, onSignInEnded)
        if (failed && !gone) setList({ failed })
      }
    }
    load()
    return () => {
      gone = true
    }
  }, [identity, stored, onSignInEnded])

  const check = async (signing: Signing) => {
    const fileId = signing.fileId
    const show = (shown?: SigningCheck | Failed, done = false) => setChecked({ fileId, shown, done })
    show()
    try {
      show(await checkSigning(signing, signingReader(clientFor(identity), signing), getPublicSigningKey, show), true)
    } catch (e) {
      const failed = failureToShow('Could not check these files', identity, e, onSignInEnded)
      if (failed) show({ failed }, true)
    }
  }

  const busy = !!checked && !checked.done

  return (
    <>
      <h3>Your signed files</h3>
      {!list ? (
        <p>Loading…</p>
      ) : 'failed' in list ? (
        <p className="error">{list.failed}</p>
      ) : list.signings.length === 0 ? (
        <p>Nothing yet. What you sign under "Sign files" is listed here.</p>
      ) : (
        <ul className="signings">
          {list.signings.map((signing) => (
            <SigningRow
              key={signing.fileId}
              signing={signing}
              checked={checked?.fileId === signing.fileId ? checked : undefined}
              busy={busy}
              onCheck={() => check(signing)}
            />
          ))}
        </ul>
      )}
    </>
  )
}

type RowProps = { signing: Signing; checked?: Checked; busy: boolean; onCheck: () => void }

function SigningRow({ signing, checked, busy, onCheck }: RowProps) {
  const shown = checked?.shown

  return (
    <li>
      <p>Signed and stored {new Date(signing.created).toLocaleString()}</p>
      <FileList files={signing.files} />
      <div className="actions">
        <button type="button" className="button" disabled={busy} onClick={onCheck}>
          {busy && checked ? 'Checking…' : 'Check'}
        </button>
      </div>
      {checked && (
        <div className="result" aria-live="polite">
          {shown && ('failed' in shown ? <p className="error">{shown.failed}</p> : <CheckOfSigning check={shown} />)}
        </div>
      )}
    </li>
  )
}

// No colour while a file is not read yet
const answerClass = (answer: FileAnswer) => (answer === 'waiting' ? undefined : answer === 'held' ? 'good' : 'bad')

function CheckOfSigning({ check }: { check: SigningCheck }) {
  return (
    <>
      <ul>
        {check.files.map((file, i) => (
          <li key={i}>
            <span className="who">{file.name}</span> <span className={answerClass(file.answer)}>{fileAnswerInWords(file.answer)}</span>
          </li>
        ))}
      </ul>
      {check.envelope && <Result result={check.envelope} />}
    </>
  )
}
