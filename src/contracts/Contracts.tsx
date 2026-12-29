import { useEffect, useState } from 'react'
import { clientFor } from '../auth/auth'
import type { Answer } from '../files/answerFile'
import type { Contract } from '../files/contractFile'
import { listAnswers, listContracts } from '../files/drive'
import { failureToShow } from '../files/refusal'
import { linkTo, type Page } from '../usePage'
import { stepsFor } from './answerContract'
import { ContractList } from './ContractList'
import { ContractView } from './ContractView'
import { inTurn } from './inTurn'
import { NewContract } from './NewContract'
import type { Sent } from './SendContract'
import { takeAnswersIn, type OfTheAnswers } from './takeAnswersIn'

type Props = { page: Exclude<Page, { is: 'tools' }>; identity: string; onSignInEnded: () => void; onSignOut: () => void }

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
  const [sent, setSent] = useState<Sent>()
  const [asked, setAsked] = useState(0)

  // Read when the page shows them, when Refresh is pressed, and each time the reader comes back to the page. The answers
  // to the reader's own contracts are taken in then, behind the list that is shown
  const shown = page.is !== 'new'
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

  if (page.is === 'new')
    return (
      <NewContract
        identity={identity}
        onSignInEnded={onSignInEnded}
        onSignOut={onSignOut}
        onSent={(now) => {
          setSent(now)
          refresh()
          // Somebody who went on elsewhere while it was sent stays there
          if (window.location.hash === linkTo.new) window.location.hash = linkTo.contracts
        }}
      />
    )

  const problem = failed && (
    <p className="error" role="alert">
      {failed}
    </p>
  )

  if (page.is === 'contract') {
    const contract = held?.fileId === page.fileId ? held : listed?.contracts.find((one) => one.fileId === page.fileId)
    return (
      <section>
        <p className="back">
          <a href={linkTo.contracts}>Back to your contracts</a>
        </p>
        {contract ? (
          // A version of it is opened once; a later one is another
          <ContractView
            key={`${contract.fileId} ${contract.versionTag}`}
            contract={contract}
            answers={listed?.answers ?? []}
            ofTheAnswers={ofTheAnswers[contract.fileId]}
            notSentTo={notSentTo[contract.fileId] ?? []}
            identity={identity}
            onHold={setHeld}
            onAnswered={(missed) => {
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
      {sent && <SentLine sent={sent} />}
      {problem}
      {listed ? (
        <ContractList {...listed} identity={identity} problemOf={(contract) => ofTheAnswers[contract.fileId]?.failed} />
      ) : (
        !failed && <p>Loading…</p>
      )}
    </section>
  )
}

function SentLine({ sent: { title, sentToAnyone, notSentTo } }: { sent: Sent }) {
  return (
    <div role="status">
      <p>
        <strong className="good">{sentToAnyone ? 'Stored and sent.' : 'Stored.'}</strong> <span className="contract-title">{title}</span>
      </p>
      {notSentTo.length > 0 && (
        <p className="error">
          Not sent to <span className="who">{notSentTo.join(', ')}</span>: they do not get this contract.
        </p>
      )}
    </div>
  )
}
