import { useEffect, useState } from 'react'
import { clientFor } from '../auth/auth'
import type { Contract } from '../files/contractFile'
import { listContracts } from '../files/drive'
import { failureToShow } from '../files/refusal'
import { linkTo, type Page } from '../usePage'
import { ContractList } from './ContractList'
import { ContractView } from './ContractView'
import { NewContract } from './NewContract'
import type { Sent } from './SendContract'

type Props = { page: Exclude<Page, { is: 'tools' }>; identity: string; onSignInEnded: () => void; onSignOut: () => void }

export function Contracts({ page, identity, onSignInEnded, onSignOut }: Props) {
  const [contracts, setContracts] = useState<Contract[]>()
  const [failed, setFailed] = useState<string>()
  const [sent, setSent] = useState<Sent>()
  const [asked, setAsked] = useState(0)

  // Read when the page shows them, when Refresh is pressed, and each time the reader comes back to the page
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
      try {
        const list = await listContracts(clientFor(identity))
        if (gone) return
        setContracts(list)
        setFailed(undefined)
      } catch (e) {
        const line = failureToShow('Could not list your contracts', identity, e, onSignInEnded)
        if (line && !gone) setFailed(line)
      }
    }
    read()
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
    const contract = contracts?.find((one) => one.fileId === page.fileId)
    return (
      <section>
        <p className="back">
          <a href={linkTo.contracts}>Back to your contracts</a>
        </p>
        {contract ? (
          <ContractView key={contract.fileId} contract={contract} identity={identity} onSignInEnded={onSignInEnded} />
        ) : (
          (problem ?? <p>{contracts ? 'This contract is not among yours.' : 'Loading…'}</p>)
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
      {contracts ? <ContractList contracts={contracts} identity={identity} /> : !failed && <p>Loading…</p>}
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
