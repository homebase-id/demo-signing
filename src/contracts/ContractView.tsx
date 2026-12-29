import { getPublicSigningKey } from '@homebase-id/js-lib/auth'
import { useEffect, useState } from 'react'
import { clientFor } from '../auth/auth'
import { CheckOfContract } from '../check/CheckOfContract'
import { checkContract, type ContractCheck } from '../check/checkContract'
import { sizeInWords } from '../files/chosenFiles'
import type { Contract } from '../files/contractFile'
import { contractReader } from '../files/drive'
import { failureToShow } from '../files/refusal'
import { timeInWords } from './deadline'
import { openContract, wholeFile, type OpenedContract } from './openContract'

type Failed = { failed: string }
type Props = { contract: Contract; identity: string; onSignInEnded: () => void }

export function ContractView({ contract: given, identity, onSignInEnded }: Props) {
  // As it was when it was opened: the list is read again behind it
  const [contract] = useState(given)
  const [opened, setOpened] = useState<OpenedContract | Failed>()

  useEffect(() => {
    let gone = false
    const open = async () => {
      try {
        const now = await openContract(contract, contractReader(clientFor(identity), contract), identity)
        if (!gone) setOpened(now)
      } catch (e) {
        const failed = failureToShow('Could not open this contract', identity, e, onSignInEnded)
        if (failed && !gone) setOpened({ failed })
      }
    }
    open()
    return () => {
      gone = true
    }
  }, [contract, identity, onSignInEnded])

  if (!opened) return <p>Opening…</p>
  if ('failed' in opened)
    return (
      <p className="error" role="alert">
        {opened.failed}
      </p>
    )

  return (
    <>
      <h2 className="contract-title">{opened.title ?? 'A contract without a title'}</h2>
      {opened.notTrusted && (
        <p className="warning" role="alert">
          <strong className="bad">Do not trust this contract.</strong> {opened.notTrusted}
        </p>
      )}
      {opened.deadline && (
        <p>
          To be signed by {timeInWords(opened.deadline)}
          {opened.overdue && <strong className="bad">, overdue</strong>}
        </p>
      )}

      <h3>
        Message from <span className="who">{contract.from}</span>
      </h3>
      {contract.message ? <p className="message">{contract.message}</p> : <p className="note">No message.</p>}

      <h3>Files</h3>
      <Files opened={opened} contract={contract} identity={identity} onSignInEnded={onSignInEnded} />

      <h3>Who signs</h3>
      <ul className="rows">
        {opened.signers.map(({ identity: signer, signedAt }) => (
          <li key={signer}>
            <span className="who">{signer}</span>
            <span>{signedAt ? `signed ${timeInWords(signedAt)}` : 'has not signed'}</span>
          </li>
        ))}
      </ul>

      <h3>Check</h3>
      {opened.signedByAnyone ? (
        <Check contract={contract} identity={identity} onSignInEnded={onSignInEnded} />
      ) : (
        <p className="note">Nobody has signed yet, so there is nothing to check.</p>
      )}
    </>
  )
}

function Files({ opened, contract, identity, onSignInEnded }: Props & { opened: OpenedContract }) {
  const [busy, setBusy] = useState<string>()
  const [failed, setFailed] = useState<string>()

  const download = async (name: string, stored: Contract['files'][number]) => {
    setBusy(name)
    setFailed(undefined)
    try {
      const url = URL.createObjectURL(await wholeFile(stored, contractReader(clientFor(identity), contract)))
      const link = document.createElement('a')
      link.href = url
      link.download = name
      link.click()
      // The browser may still be reading it
      setTimeout(() => URL.revokeObjectURL(url), 60_000)
    } catch (e) {
      setFailed(failureToShow(`Could not download ${name}`, identity, e, onSignInEnded))
    }
    setBusy(undefined)
  }

  return (
    <>
      <ul className="rows">
        {opened.files.map(({ name, size, stored }, i) => (
          <li key={i}>
            <span>
              <span className="who">{name}</span>, {sizeInWords(size)}
            </span>
            {stored ? (
              <button
                type="button"
                className="button plain"
                aria-label={`Download ${name}`}
                disabled={busy !== undefined}
                onClick={() => download(name, stored)}
              >
                {busy === name ? 'Downloading…' : 'Download'}
              </button>
            ) : (
              <span className="bad">did not come with this contract</span>
            )}
          </li>
        ))}
      </ul>
      {failed && (
        <p className="error" role="alert">
          {failed}
        </p>
      )}
    </>
  )
}

function Check({ contract, identity, onSignInEnded }: Props) {
  const [busy, setBusy] = useState(false)
  const [shown, setShown] = useState<ContractCheck | Failed>()

  const check = async () => {
    setBusy(true)
    setShown(undefined)
    try {
      setShown(await checkContract(contract, contractReader(clientFor(identity), contract), getPublicSigningKey, setShown))
    } catch (e) {
      const failed = failureToShow('Could not check this contract', identity, e, onSignInEnded)
      if (failed) setShown({ failed })
    }
    setBusy(false)
  }

  return (
    <>
      <p className="note">
        Compares the files with what was signed, and asks the identity of everybody who signed whether the key is theirs.
      </p>
      <div className="actions">
        <button type="button" className="button" disabled={busy} onClick={check}>
          {busy ? 'Checking…' : 'Check'}
        </button>
      </div>
      <div className="result" aria-live="polite">
        {shown && ('failed' in shown ? <p className="error">{shown.failed}</p> : <CheckOfContract check={shown} />)}
      </div>
    </>
  )
}
