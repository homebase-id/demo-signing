import { useCallback, useEffect, useState } from 'react'
import { clientFor } from '../auth/auth'
import type { Answer } from '../files/answerFile'
import type { Contract } from '../files/contractFile'
import { listAnswers, listContracts } from '../files/drive'
import { failureToShow } from '../files/refusal'
import { IconButton } from '../ui/Button'
import { Icon, Spinner } from '../ui/Icon'
import { Snackbar, type Said } from '../ui/Snackbar'
import { TopBar } from '../ui/TopBar'
import { goTo, linkTo, type Page } from '../usePage'
import { stepsFor } from './answerContract'
import { backToList } from './backToList'
import { ContractList } from './ContractList'
import { ContractView } from './ContractView'
import { inTurn } from './inTurn'
import { NewContract } from './NewContract'
import { sentToAnyone } from './organizeContract'
import type { OnSent } from './SendContract'
import { isReplacedBy, standingOf } from './standing'
import { takeAnswersIn, type OfTheAnswers } from './takeAnswersIn'

type Props = { page: Exclude<Page, { is: 'demo' }>; identity: string; onSignInEnded: () => void; onSignOut: () => void }

type SentNow = { sent: Parameters<OnSent>[0]; notCancelled?: string }
type Listed = { contracts: Contract[]; answers: Answer[] }
const readList = async (identity: string): Promise<Listed> => {
  const client = clientFor(identity)
  const [contracts, answers] = await Promise.all([listContracts(client), listAnswers(client)])
  return { contracts, answers }
}

export function Contracts({ page, identity, onSignInEnded, onSignOut }: Props) {
  const [listed, setListed] = useState<Listed>()
  // Both by the file id of the contract
  const [ofTheAnswers, setOfTheAnswers] = useState<Record<string, OfTheAnswers>>({})
  const [notSentTo, setNotSentTo] = useState<Record<string, string[]>>({}) // stays until it is sent again
  const [held, setHeld] = useState<Contract>()
  const [failed, setFailed] = useState<string>()
  const [sent, setSent] = useState<SentNow>()
  const [asked, setAsked] = useState(0)
  const [reading, setReading] = useState(false)
  const [said, setSaid] = useState<Said>()
  const saidIt = useCallback(() => setSaid(undefined), [])

  // Read when the page shows them, when Refresh is pressed, and each time the reader comes back to the page. The answers
  // to the reader's own contracts are taken in then, behind the list that is shown. A new contract needs them only to find
  // the one it replaces, when the page was loaded there
  const shown = page.is !== 'new' || (!!page.replaces && !listed)
  const refresh = () => setAsked((count) => count + 1)
  useEffect(() => {
    window.addEventListener('focus', refresh)
    return () => window.removeEventListener('focus', refresh)
  }, [])
  useEffect(() => {
    if (!shown) return
    let gone = false
    const read = async () => {
      // Another reading was asked for while this one waited its turn
      if (gone) return
      setReading(true)
      try {
        const list = await readList(identity)
        setListed(list)
        setFailed(undefined)

        const came = await takeAnswersIn(list.contracts, list.answers, identity, stepsFor(identity))
        const told: Record<string, OfTheAnswers> = {}
        for (const [fileId, { unusable, notSentTo: missed, failed: why }] of came) {
          told[fileId] = { unusable, failed: why ? failureToShow('Could not take in the answers', identity, why, onSignInEnded) : undefined }
          if (missed) setNotSentTo((before) => ({ ...before, [fileId]: missed }))
        }
        setOfTheAnswers(told)
        if ([...came.values()].some((one) => one.notSentTo)) setListed(await readList(identity))
      } catch (e) {
        setFailed(failureToShow('Could not list your contracts', identity, e, onSignInEnded))
      }
      setReading(false)
    }
    inTurn(read)
    return () => {
      gone = true
    }
  }, [shown, asked, identity, onSignInEnded])

  const problem = failed && (
    <div className="notice bad page" role="alert">
      <Icon name="error" />
      <p>{failed}</p>
    </div>
  )
  // What stands there while a page has nothing to show yet, or never will
  const instead = (title: string, otherwise: string) => (
    <>
      <TopBar title={title} back={backToList} />
      {problem || (listed ? <p className="loading">{otherwise}</p> : <Loading />)}
    </>
  )
  const snackbar = <Snackbar said={said} onGone={saidIt} />

  if (page.is === 'new') {
    const replaced = listed?.contracts.find((one) => one.fileId === page.replaces)
    if (page.replaces && !(replaced && standingOf(replaced, identity).may.replace))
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
    const contract = held?.fileId === page.fileId ? held : listed?.contracts.find((one) => one.fileId === page.fileId)
    if (!contract) return instead('Contract', 'This contract is not among yours.')
    return (
      <>
        <ContractView
          key={contract.fileId}
          contract={contract}
          answers={listed?.answers ?? []}
          ofTheAnswers={ofTheAnswers[contract.fileId]}
          notSentTo={notSentTo[contract.fileId] ?? []}
          replaced={contract.replaces && listed?.contracts.find((one) => isReplacedBy(one, contract))}
          identity={identity}
          onHold={setHeld}
          onChanged={(missed) => {
            setNotSentTo((before) => ({ ...before, [contract.fileId]: missed }))
            refresh()
          }}
          onSay={(text) => setSaid({ text })}
          onSignInEnded={onSignInEnded}
          onSignOut={onSignOut}
        />
        {snackbar}
      </>
    )
  }

  return (
    <div className="page">
      <div className="page-head">
        <h1>Contracts</h1>
        <IconButton icon="refresh" label="Refresh" busy={reading && !!listed} onClick={refresh} />
        {!!listed?.contracts.length && (
          <a className="button filled with-icon new-button" href={linkTo.new}>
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
        <ContractList {...listed} identity={identity} problemOf={(contract) => ofTheAnswers[contract.fileId]?.failed} />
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
  const { title, notSentTo, replaced } = sent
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
