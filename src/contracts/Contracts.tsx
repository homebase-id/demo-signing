import { useEffect, useState } from 'react'
import { clientFor } from '../auth/auth'
import type { Answer } from '../files/answerFile'
import type { Contract } from '../files/contractFile'
import { listAnswers, listContracts } from '../files/drive'
import { failureToShow } from '../files/refusal'
import { linkTo, pageOf, type Page } from '../usePage'
import { stepsFor } from './answerContract'
import { ContractList } from './ContractList'
import { ContractView } from './ContractView'
import { inTurn } from './inTurn'
import { NewContract } from './NewContract'
import { sentToAnyone } from './organizeContract'
import type { OnSent } from './SendContract'
import { isReplacedBy, standingOf } from './standing'
import { takeAnswersIn, type OfTheAnswers } from './takeAnswersIn'

type Props = { page: Exclude<Page, { is: 'tools' }>; identity: string; onSignInEnded: () => void; onSignOut: () => void }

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
    }
    inTurn(read)
    return () => {
      gone = true
    }
  }, [shown, asked, identity, onSignInEnded])

  const problem = failed && (
    <p className="error" role="alert">
      {failed}
    </p>
  )
  const back = (
    <p className="back">
      <a href={linkTo.contracts}>Back to your contracts</a>
    </p>
  )

  if (page.is === 'new') {
    const replaced = listed?.contracts.find((one) => one.fileId === page.replaces)
    if (page.replaces && !(replaced && standingOf(replaced, identity).may.replace))
      return (
        <section>
          {back}
          {problem ?? <p>{listed ? 'This contract is not one you can cancel and replace.' : 'Loading…'}</p>}
        </section>
      )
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
          // Somebody who went on elsewhere while it was sent stays there
          if (pageOf(window.location.hash).is === 'new') window.location.hash = linkTo.contracts
        }}
      />
    )
  }

  if (page.is === 'contract') {
    const contract = held?.fileId === page.fileId ? held : listed?.contracts.find((one) => one.fileId === page.fileId)
    return (
      <section>
        {back}
        {contract ? (
          // A version of it is opened once; a later one is another
          <ContractView
            key={`${contract.fileId} ${contract.versionTag}`}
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
            onSignInEnded={onSignInEnded}
            onSignOut={onSignOut}
          />
        ) : (
          (problem ?? <p>{listed ? 'This contract is not among yours.' : 'Loading…'}</p>)
        )}
      </section>
    )
  }

  return (
    <section>
      <div className="page-head">
        <h2>Your contracts</h2>
        <div className="actions">
          <a className="button" href={linkTo.new} onClick={() => setSent(undefined)}>
            New contract
          </a>
          <button type="button" className="button plain" onClick={refresh}>
            Refresh
          </button>
        </div>
      </div>
      {sent && <SentLine {...sent} />}
      {problem}
      {listed ? (
        <ContractList {...listed} identity={identity} problemOf={(contract) => ofTheAnswers[contract.fileId]?.failed} />
      ) : (
        !failed && <p>Loading…</p>
      )}
    </section>
  )
}

function SentLine({ sent, notCancelled }: SentNow) {
  const { title, notSentTo, replaced } = sent
  return (
    <div role="status">
      <p>
        <strong className="good">{sentToAnyone(sent) ? 'Stored and sent.' : 'Stored.'}</strong> <span className="contract-title">{title}</span>
      </p>
      {notSentTo.length > 0 && (
        <p className="error">
          Not sent to <span className="who">{notSentTo.join(', ')}</span>: they do not get this contract.
        </p>
      )}
      {replaced && !replaced.failed && (
        <p>
          The one it replaces is cancelled: <span className="contract-title">{replaced.title}</span>
        </p>
      )}
      {replaced && replaced.notSentTo.length > 0 && (
        <p className="error">
          That it is cancelled was not sent to <span className="who">{replaced.notSentTo.join(', ')}</span>: they see it as it was before.
        </p>
      )}
      {notCancelled && <p className="error">{notCancelled}</p>}
    </div>
  )
}
