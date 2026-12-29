import { Fragment, useState, type ReactNode } from 'react'
import { reasonInWords, type Answer } from '../files/answerFile'
import type { Contract } from '../files/contractFile'
import { useNames } from '../people/people'
import { Person, PersonName } from '../people/Person'
import { IconButton } from '../ui/Button'
import { Icon } from '../ui/Icon'
import { SearchField } from '../ui/SearchField'
import { linkTo } from '../usePage'
import { versionOf, type Checked } from './checkContracts'
import { timeInWords } from './deadline'
import { mustGo, rejectionsOf } from './rejectContract'
import { isContractFound } from './search'
import { SignerPictures } from './SignerPictures'
import { sortContracts } from './sortContracts'
import { standingOf, type Standing } from './standing'
import { timeLeft } from './timeLeft'

type Props = {
  contracts: Contract[]
  answers: Answer[]
  identity: string
  checked: Checked // what is known by now of the contracts of others
  checking: boolean
  problemOf: (contract: Contract) => string | undefined // with taking in the answers to it
  onForget: (line: Answer) => void // of one that was rejected
}

export function ContractList({ contracts: all, answers, identity, checked, checking, problemOf, onForget }: Props) {
  const [query, setQuery] = useState('')
  const names = useNames()

  const openedOf = (contract: Contract) => checked.get(versionOf(contract, identity, answers))
  // One that fails a check is not listed: it is being removed
  const contracts = all.filter((contract) => {
    const opened = openedOf(contract)
    return !opened || !mustGo(contract, opened, identity, answers)
  })
  const rejections = rejectionsOf(identity, all, answers)

  if (contracts.length === 0 && rejections.length === 0)
    return (
      <div className="empty">
        <span className="round-icon">
          <Icon name="description" size={36} />
        </span>
        <h2>No contracts yet</h2>
        <p className="note">One that somebody sends you is listed here, and so is each one you make.</p>
        <a className="button tonal" href={linkTo.new}>
          New contract
        </a>
      </div>
    )

  const found = contracts.filter((contract) => isContractFound(query, contract, names))
  const foundRejected = rejections.filter(({ rejected }) => isContractFound(query, { title: rejected!.title, from: rejected!.organizer, signers: [] }, names))
  const known = (contract: Contract) => openedOf(contract)?.known ?? contract
  const { forYou, forOthers, done } = sortContracts(found, identity, answers, known)
  const entry = (contract: Contract): EntryProps => {
    const opened = openedOf(contract)
    const problem = opened?.notTrusted ? `Do not trust this contract. ${opened.notTrusted}` : problemOf(contract)
    return { contract, identity, standing: standingOf(known(contract), identity, answers), isChecked: contract.from === identity || !!opened, checking, problem }
  }

  return (
    <>
      <SearchField label="Search contracts and people" value={query} onChange={setQuery} />
      {found.length + foundRejected.length === 0 && (
        <p className="nothing-found" role="status">
          No results found for '{query.trim()}'
        </p>
      )}
      {forYou.length > 0 && (
        <section>
          <h2 className="section-title">Waiting for you</h2>
          <ul className="cards">
            {forYou.map((contract) => (
              <ForYou key={contract.fileId} {...entry(contract)} />
            ))}
          </ul>
        </section>
      )}
      <Rows name="Waiting for others" entries={forOthers.map(entry)} />
      <Rows name="Done" entries={done.map(entry)}>
        {foundRejected.map((line) => (
          <Rejected key={line.contractId} line={line} onForget={() => onForget(line)} />
        ))}
      </Rows>
    </>
  )
}

type EntryProps = {
  contract: Contract
  identity: string
  standing: Standing
  isChecked: boolean // until then who signed is its organizer's word, and is not said
  checking: boolean
  problem?: string
}

function Deadline({ contract: { deadline }, standing: { overdue } }: Pick<EntryProps, 'contract' | 'standing'>) {
  if (!deadline) return null
  return (
    <span className={overdue ? 'fact bad' : 'fact'}>
      <Icon name="event" size={18} />
      {overdue ? 'Overdue' : timeLeft(deadline)}
      <span className="fact-more">{timeInWords(deadline)}</span>
    </span>
  )
}

// Who has signed, as it was checked: with the key each publishes, for a contract of somebody else's
function SignedBy({ standing: { signers, signatures }, isChecked, checking }: Pick<EntryProps, 'standing' | 'isChecked' | 'checking'>) {
  const signed = signers.filter((signer) => signer.is === 'signed').length
  const count = `${signed} of ${signers.length} signed`
  const words = () => {
    if (checking && (!isChecked || signatures === 'checking')) return 'Checking…'
    if (!isChecked) return 'Could not be checked now'
    if (signatures === 'not checked') return `${count}, and not every signature could be checked now`
    if (signed < signers.length) return count
    return signers.length === 1 ? 'Signed' : 'Signed by everybody'
  }
  return (
    <span className="fact">
      <SignerPictures signers={signers} isChecked={isChecked} />
      <span>{words()}</span>
    </span>
  )
}

function ForYou({ contract, identity, standing, problem, ...more }: EntryProps) {
  return (
    <li className="card for-you">
      <h3>
        <bdi>{contract.title}</bdi>
      </h3>
      <Person odinId={contract.from} you={contract.from === identity}>
        <span className="person-note">{contract.from === identity ? 'You made it, and have not signed it' : 'asks for your signature'}</span>
      </Person>
      <div className="facts">
        <Deadline contract={contract} standing={standing} />
        <SignedBy standing={standing} {...more} />
      </div>
      <Declined standing={standing} />
      {problem && <p className="bad">{problem}</p>}
      <a className="button filled" href={linkTo.contract(contract.fileId)} aria-label={`Review and sign ${contract.title}`}>
        Review and sign
      </a>
    </li>
  )
}

function Rows({ name, entries, children = [] }: { name: string; entries: EntryProps[]; children?: ReactNode[] }) {
  if (entries.length + children.length === 0) return null
  return (
    <section>
      <h2 className="section-title">{name}</h2>
      <ul className="rows">
        {entries.map((entry) => (
          <Row key={entry.contract.fileId} {...entry} />
        ))}
        {children}
      </ul>
    </section>
  )
}

function Row({ contract, identity, standing, problem, ...more }: EntryProps) {
  const { answered, is } = standing
  return (
    <li>
      <a className="row" href={linkTo.contract(contract.fileId)}>
        <span className="row-text">
          <span className="row-title">
            <bdi>{contract.title}</bdi>
          </span>
          <span className="row-from">{contract.from === identity ? 'From you' : <>From <PersonName odinId={contract.from} /></>}</span>
          <span className="facts">
            <SignedBy standing={standing} {...more} />
            {contract.cancelled &&
              (is === 'cancelled' ? (
                <span className="fact bad">Cancelled {timeInWords(contract.cancelled.time)}</span>
              ) : (
                <span className="fact">{contract.from} says it is cancelled</span>
              ))}
            {is === 'waiting for others' && <Deadline contract={contract} standing={standing} />}
          </span>
          <Declined standing={standing} />
          {answered === 'signed' && <span className="row-note">You sent your signature. It shows when {contract.from} opens this app</span>}
          {answered === 'declined' && <span className="row-note">You declined</span>}
          {problem && <span className="row-note bad">{problem}</span>}
        </span>
        <Icon name="arrowRight" />
      </a>
    </li>
  )
}

// What stays of a contract that failed a check: it is gone, and cannot be opened
function Rejected({ line: { rejected }, onForget }: { line: Answer; onForget: () => void }) {
  const { title, organizer, reason } = rejected!
  return (
    <li className="row">
      <span className="row-text">
        <span className="row-title">
          <bdi>{title}</bdi>
        </span>
        <span className="row-from">
          From <PersonName odinId={organizer} />
        </span>
        <span className="row-note bad">Rejected, and removed: {reasonInWords(reason)}</span>
      </span>
      <IconButton icon="close" label={`Remove ${title} from the list`} onClick={onForget} />
    </li>
  )
}

const Declined = ({ standing: { declined, rejected } }: Pick<EntryProps, 'standing'>) => (
  <>
    {declined.length > 0 && (
      <span className="row-note bad">
        {declined.map((who, i) => (
          <Fragment key={who}>
            {i > 0 && ', '}
            <PersonName odinId={who} />
          </Fragment>
        ))}{' '}
        declined
      </span>
    )}
    {rejected.map(({ identity: who, reason }) => (
      <span key={who} className="row-note bad">
        The app of <PersonName odinId={who} /> rejected it: {reasonInWords(reason)}
      </span>
    ))}
  </>
)
