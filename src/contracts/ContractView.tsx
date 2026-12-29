import { getPublicSigningKey } from '@homebase-id/js-lib/auth'
import { useEffect, useState } from 'react'
import { clientFor } from '../auth/auth'
import { CheckOfContract } from '../check/CheckOfContract'
import { checkContract, type ContractCheck } from '../check/checkContract'
import { sizeInWords } from '../files/chosenFiles'
import { lastAnswerOf, type Answer } from '../files/answerFile'
import type { Contract } from '../files/contractFile'
import { contractReader } from '../files/drive'
import { failureToShow } from '../files/refusal'
import { linkTo } from '../usePage'
import { AnswerContract } from './AnswerContract'
import { timeInWords } from './deadline'
import { openContract, typeToOpen, wholeFile, type OpenedContract } from './openContract'
import { OrganizeContract } from './OrganizeContract'
import { standingOf } from './standing'
import type { OfTheAnswers } from './takeAnswersIn'
import type { OnHold } from './useHold'

type Failed = { failed: string }
type Props = { contract: Contract; identity: string; onSignInEnded: () => void }
type ViewProps = Props & {
  answers: Answer[]
  ofTheAnswers?: OfTheAnswers
  notSentTo: string[] // who was not sent the contract when it was last changed
  replaced?: Contract // the one that this one says it replaces, when the reader has it
  onHold: OnHold
  onChanged: (notSentTo: string[]) => void
  onSignOut: () => void
}

export function ContractView({ contract: given, answers, ofTheAnswers, notSentTo, replaced, identity, onHold, onChanged, onSignInEnded, onSignOut }: ViewProps) {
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

  const organizes = contract.from === identity
  const { overdue, answered, youSigned, may } = standingOf(
    {
      ...contract,
      deadline: opened.deadline,
      signers: opened.signers.map((signer) => signer.identity),
      signed: opened.signers.filter((signer) => signer.signedAt).map((signer) => signer.identity),
      notTrusted: opened.notTrusted,
    },
    identity,
    answers,
  )
  // Of others only the organizer goes by an answer: it is for nobody else
  const answerOf = (signer: string) => (organizes || signer === identity ? lastAnswerOf(signer, contract, answers) : undefined)
  const statusOf = ({ identity: signer, signedAt }: OpenedContract['signers'][number]) => {
    if (signedAt) return `signed ${timeInWords(signedAt)}`
    const answer = answerOf(signer)?.answer
    if (answer === 'declined') return 'declined'
    return answer === 'signed' && signer === identity ? `signed, not added${contract.cancelled ? '' : ' yet'}` : 'has not signed'
  }
  const reasons = opened.signers.flatMap((signer) => {
    const answer = signer.signedAt ? undefined : answerOf(signer.identity)
    return answer?.answer === 'declined' && answer.note ? [answer] : []
  })

  return (
    <>
      <h2 className="contract-title">{opened.title ?? 'A contract without a title'}</h2>
      {opened.notTrusted && (
        <p className="warning" role="alert">
          <strong className="bad">Do not trust this contract.</strong> {opened.notTrusted}
        </p>
      )}
      {contract.cancelled && (
        <div className="warning">
          <p>
            <strong className="bad">Cancelled</strong> by <span className="who">{contract.from}</span>, {timeInWords(contract.cancelled.time)}. Nobody can
            sign it any more.
          </p>
          {contract.cancelled.message && <p className="message">{contract.cancelled.message}</p>}
          {youSigned && <p>You signed it, and your signature stays what it is: cancelling takes none back.</p>}
        </div>
      )}
      {contract.replaces && (
        <p>
          In place of{' '}
          {replaced ? (
            <a className="contract-title" href={linkTo.contract(replaced.fileId)}>
              {contract.replaces.title}
            </a>
          ) : (
            <span className="contract-title">{contract.replaces.title}</span>
          )}
        </p>
      )}
      {opened.deadline && (
        <p>
          To be signed by {timeInWords(opened.deadline)}
          {overdue && <strong className="bad">, overdue</strong>}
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
        {opened.signers.map((signer) => (
          <li key={signer.identity}>
            <span className="who">{signer.identity}</span>
            <span>{statusOf(signer)}</span>
          </li>
        ))}
      </ul>
      {reasons.map(({ from, note }) => (
        <div key={from}>
          <p>
            <span className="who">{from}</span> declined and says:
          </p>
          <p className="message">{note}</p>
        </div>
      ))}
      {ofTheAnswers?.unusable.map(({ from, reason, notNow }, i) => (
        <p key={i} className="error">
          <span className="who">{from}</span> sent an answer that cannot be used{notNow && ' now, and is tried again later'}: {reason}.
        </p>
      ))}
      {ofTheAnswers?.failed && <p className="error">{ofTheAnswers.failed}</p>}
      {notSentTo.length > 0 && (
        <p className="error">
          The latest change was not sent to <span className="who">{notSentTo.join(', ')}</span>: they see the contract as it was before.
        </p>
      )}

      {(may.sign || answered) && !opened.notTrusted && opened.envelope && (
        <AnswerContract
          contract={contract}
          envelope={opened.envelope}
          identity={identity}
          answered={answered}
          may={may}
          onHold={onHold}
          onAnswered={onChanged}
          onSignInEnded={onSignInEnded}
          onSignOut={onSignOut}
        />
      )}
      {may.cancel && (
        <OrganizeContract
          contract={contract}
          may={may}
          identity={identity}
          onHold={onHold}
          // Who has signed is not reminded, and may still miss the change before
          onChanged={(missed, what) => onChanged(what === 'reminded' ? [...notSentTo.filter((who) => contract.signed.includes(who)), ...missed] : missed)}
          onSignInEnded={onSignInEnded}
        />
      )}

      <h3>Check</h3>
      {opened.signedByAnyone ? (
        <Check signers={opened.signers.map((signer) => signer.identity)} contract={contract} identity={identity} onSignInEnded={onSignInEnded} />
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

  // The tab is opened at once, by the click: a browser lets none open after a wait
  const open = async (name: string, stored: Contract['files'][number], type: string) => {
    setFailed(undefined)
    const tab = window.open('', '_blank')
    if (!tab) return setFailed(`Could not open ${name}: this browser lets the app open no tab.`)
    tab.opener = null
    tab.document.title = name
    setBusy(name)
    try {
      // The address is kept while this page is: the tab may ask for it again
      tab.location.replace(URL.createObjectURL(await wholeFile(stored, contractReader(clientFor(identity), contract), type)))
    } catch (e) {
      tab.close()
      setFailed(failureToShow(`Could not open ${name}`, identity, e, onSignInEnded))
    }
    setBusy(undefined)
  }

  return (
    <>
      <ul className="rows">
        {opened.files.map(({ name, size, stored }, i) => {
          const type = stored && typeToOpen(stored)
          return (
            <li key={i}>
              <span>
                <span className="who">{name}</span>, {sizeInWords(size)}
              </span>
              {stored ? (
                <span className="buttons">
                  {busy === name && <span role="status">Reading…</span>}
                  {type && (
                    <button
                      type="button"
                      className="button plain"
                      aria-label={`Open ${name} in a new tab`}
                      disabled={busy !== undefined}
                      onClick={() => open(name, stored, type)}
                    >
                      Open
                    </button>
                  )}
                  <button
                    type="button"
                    className="button plain"
                    aria-label={`Download ${name}`}
                    disabled={busy !== undefined}
                    onClick={() => download(name, stored)}
                  >
                    Download
                  </button>
                </span>
              ) : (
                <span className="bad">did not come with this contract</span>
              )}
            </li>
          )
        })}
      </ul>
      {failed && (
        <p className="error" role="alert">
          {failed}
        </p>
      )}
    </>
  )
}

function Check({ signers, contract, identity, onSignInEnded }: Props & { signers: string[] }) {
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
        {shown && ('failed' in shown ? <p className="error">{shown.failed}</p> : <CheckOfContract check={shown} signers={signers} />)}
      </div>
    </>
  )
}
