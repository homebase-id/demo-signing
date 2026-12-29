import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { isAnswerTo, reasonInWords, type Answer } from '../files/answerFile'
import type { Contract } from '../files/contractFile'
import type { Listed, SentTo } from '../files/drive'
import { failureToShow } from '../files/refusal'
import { Button, IconButton } from '../ui/Button'
import { Icon, Spinner } from '../ui/Icon'
import { TopBar } from '../ui/TopBar'
import { goTo, linkTo, type Page } from '../usePage'
import { backToList } from './backToList'
import { contractChecks, versionOf, type Checked } from './checkContracts'
import { ContractList } from './ContractList'
import { ContractView } from './ContractView'
import { NewContract, type OnSent } from './NewContract'
import { readContracts, sentToAnyone, stillNotSentTo } from './organizeContract'
import { forgetRejection, rejectedBefore } from './rejectContract'
import { isReplacedBy, isSame, standingOf } from './standing'
import type { OfTheAnswers } from './takeAnswersIn'
import { useWhenBack } from './useWhenBack'
import { notReadNow } from './whereItStands'

type Props = { page: Exclude<Page, { is: 'demo' }>; identity: string; onSignInEnded: () => void; onSignOut: () => void }

type SentNow = { sent: Parameters<OnSent>[0]; notCancelled?: string }

export function Contracts({ page, identity, onSignInEnded, onSignOut }: Props) {
  const [listed, setListed] = useState<Listed>()
  // By the file id of the contract
  const [ofTheAnswers, setOfTheAnswers] = useState<Record<string, OfTheAnswers>>({})
  const [notSentTo, setNotSentTo] = useState<Record<string, string[]>>({}) // stays until it is sent again
  const [notKnown, setNotKnown] = useState<Record<string, string>>({}) // of what was asked, whether it was done: until the next reading
  const [held, setHeld] = useState<Contract>()
  const [failed, setFailed] = useState<string>()
  const [sent, setSent] = useState<SentNow>()
  const [asked, setAsked] = useState(0)
  const [reading, setReading] = useState(false)
  const refresh = () => setAsked((count) => count + 1)

  const [checked, setChecked] = useState<Checked>(new Map())
  const [notRejected, setNotRejected] = useState<Record<string, string | undefined>>({}) // why not, as it was last tried
  const [checking, setChecking] = useState(0)
  const [{ checkAll, fails }] = useState(() =>
    contractChecks(identity, {
      checked: (version, opened) => setChecked((before) => new Map(before).set(version, opened)),
      rejected: (contract, line) => {
        if (!line) return refresh()
        setListed(
          (before) =>
            before && {
              contracts: before.contracts.filter((one) => one.fileId !== contract.fileId),
              answers: [line, ...before.answers.filter((one) => one.fileId !== line.fileId)],
            },
        )
      },
      notRejected: ({ fileId }, why) => {
        const line = failureToShow('Could not reject this contract', identity, why, onSignInEnded)
        setNotRejected((before) => ({ ...before, [fileId]: line }))
      },
    }),
  )

  // Read when the page shows them, when Refresh is pressed, and each time the reader comes back to the page. The answers
  // to the reader's own contracts are taken in then, behind the list that is shown. A new contract needs them only to find
  // the one it replaces, when the page was loaded there
  const shown = page.is !== 'new' || (!!page.replaces && !listed)
  const changed = useCallback(
    (fileId: string, sent: SentTo) => setNotSentTo((before) => ({ ...before, [fileId]: stillNotSentTo(before[fileId] ?? [], sent) })),
    [],
  )
  useWhenBack(refresh)
  useEffect(() => {
    if (!shown) return
    let gone = false
    const read = async () => {
      let last: Listed | undefined
      try {
        await readContracts(identity, {
          // Another reading may have been asked for while this one waited its turn
          begin: () => {
            if (!gone) setReading(true)
            return !gone
          },
          listed: (list) => {
            last = list
            setListed(list)
            setNotKnown({})
            setFailed(undefined)
          },
          takenIn: (came) => {
            const told: Record<string, OfTheAnswers> = {}
            for (const [fileId, { unusable, tooLate, sent, failed: why }] of came) {
              told[fileId] = { unusable, tooLate, failed: why ? failureToShow('Could not take in the answers', identity, why, onSignInEnded) : undefined }
              if (sent) changed(fileId, sent)
            }
            setOfTheAnswers(told)
          },
        })
      } catch (e) {
        setFailed(failureToShow('Could not list your contracts', identity, e, onSignInEnded))
      }
      setReading(false)
      if (!last) return
      setChecking((count) => count + 1)
      await checkAll(last)
      setChecking((count) => count - 1)
    }
    read()
    return () => {
      gone = true
    }
  }, [shown, asked, identity, changed, checkAll, onSignInEnded])

  const forget = (line: Answer) =>
    forgetRejection(identity, line)
      .catch((e) => setFailed(failureToShow('Could not remove it from the list', identity, e, onSignInEnded)))
      .finally(refresh)

  const problem = failed && (
    <div className="notice bad page" role="alert">
      <Icon name="error" />
      <p>{failed}</p>
    </div>
  )
  // What stands there while a page has nothing to show yet, or never will
  const instead = (title: string, otherwise?: ReactNode) => (
    <>
      <TopBar title={title} back={backToList} />
      {problem || (listed && otherwise ? <p className="loading">{otherwise}</p> : <Loading />)}
    </>
  )

  if (page.is === 'new') {
    const replaced = listed?.contracts.find((one) => one.fileId === page.replaces)
    const opened = replaced && checked.get(versionOf(replaced, identity, []))
    if (replaced && !opened && (reading || checking > 0)) return instead('New contract')
    if (page.replaces && !(replaced && standingOf(opened?.known ?? replaced, identity).may.cancel))
      return instead('New contract', 'This contract is not one you can cancel and replace.')
    return (
      <NewContract
        key={page.replaces}
        identity={identity}
        replaced={replaced}
        onSignInEnded={onSignInEnded}
        onSignOut={onSignOut}
        onSent={(now, notCancelled) => {
          setSent({ sent: now, notCancelled })
          refresh()
          goTo(linkTo.contracts)
        }}
      />
    )
  }

  if (page.is === 'contract') {
    const contract = held && isSame(held, page) ? held : listed?.contracts.find((one) => isSame(one, page))
    if (!contract) {
      const answers = listed?.answers ?? []
      const { rejected: gone } = rejectedBefore(identity, page, answers) ?? {}
      const isSigned = answers.some((answer) => answer.from === identity && answer.answer === 'signed' && isAnswerTo(page, answer))
      return instead('Contract', gone ? `This contract was rejected, and removed: ${reasonInWords(gone.reason)}.` : isSigned ? notReadNow : 'This contract is not among yours.')
    }
    if (contract.isLocked)
      return instead(
        'Contract',
        <span className="row with-button">
          <span className="row-text">{contract.title}.</span>
          <Button kind="tonal" onClick={onSignOut}>
            Sign out and in again
          </Button>
        </span>,
      )
    return (
      <ContractView
        key={linkTo.contract(contract)}
        contract={contract}
        answers={listed?.answers ?? []}
        checked={checked}
        ofTheAnswers={ofTheAnswers[contract.fileId]}
        notSentTo={notSentTo[contract.fileId] ?? []}
        replaced={contract.replaces && listed?.contracts.find((one) => isReplacedBy(one, contract))}
        identity={identity}
        onHold={setHeld}
        notKnown={notKnown[contract.fileId]}
        onNotKnown={(line) => setNotKnown((before) => ({ ...before, [contract.fileId]: line }))}
        notRejected={notRejected[contract.fileId]}
        onFails={(one, opened) => {
          setNotRejected((before) => ({ ...before, [one.fileId]: undefined }))
          fails(one, opened)
        }}
        onChanged={(sent) => {
          if (sent) changed(contract.fileId, sent)
          refresh()
        }}
        onSignInEnded={onSignInEnded}
        onSignOut={onSignOut}
      />
    )
  }

  return (
    <div className="page">
      <div className="page-head">
        <h1>Contracts</h1>
        <IconButton icon="refresh" label="Refresh" busy={reading && !!listed} onClick={refresh} />
        {!!listed?.contracts.length && (
          <a className="button filled with-icon" href={linkTo.new}>
            <span className="button-label">
              <Icon name="add" size={18} />
              New contract
            </span>
          </a>
        )}
      </div>
      {sent && <SentNotice {...sent} onClose={() => setSent(undefined)} />}
      {problem}
      {listed ? (
        <ContractList
          {...listed}
          checked={checked}
          checking={reading || checking > 0}
          identity={identity}
          problemOf={(contract) => ofTheAnswers[contract.fileId]?.failed}
          onForget={forget}
          onSignOut={onSignOut}
        />
      ) : (
        !failed && <Loading />
      )}
    </div>
  )
}

const Loading = () => (
  <p className="loading" role="status">
    <Spinner size={24} /> Loading…
  </p>
)

// What became of a contract that was just sent. It stays until it is closed: it may name somebody who did not get it
function SentNotice({ sent, notCancelled, onClose }: SentNow & { onClose: () => void }) {
  const { title, notSentTo, notKnown, replaced } = sent
  return (
    <div className="notice">
      <Icon name="checkCircle" className="good" />
      <div role="status">
        <p>
          <strong>{sentToAnyone(sent) ? 'Sent.' : 'Stored.'}</strong> <bdi>{title}</bdi>
        </p>
        {notSentTo.length > 0 && (
          <p className="bad">Not sent to {notSentTo.join(', ')}: they do not get this contract.</p>
        )}
        {notKnown && (
          <p>It is not known whether everybody was sent it: the answer of your identity was lost. “Send it again” in its menu makes sure.</p>
        )}
        {replaced && !replaced.failed && (
          <p>
            The one it replaces is cancelled: <bdi>{replaced.title}</bdi>
          </p>
        )}
        {replaced && replaced.notSentTo.length > 0 && (
          <p className="bad">That it is cancelled was not sent to {replaced.notSentTo.join(', ')}: they see it as it was before.</p>
        )}
        {notCancelled && <p className="bad">{notCancelled}</p>}
      </div>
      <IconButton icon="close" label="Close this message" onClick={onClose} />
    </div>
  )
}
