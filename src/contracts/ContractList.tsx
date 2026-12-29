import { Fragment, useState } from 'react'
import type { Answer } from '../files/answerFile'
import type { Contract } from '../files/contractFile'
import { useNames } from '../people/people'
import { Person, PersonName } from '../people/Person'
import { Icon } from '../ui/Icon'
import { SearchField } from '../ui/SearchField'
import { linkTo } from '../usePage'
import { timeInWords } from './deadline'
import { isContractFound } from './search'
import { SignerPictures } from './SignerPictures'
import { sortContracts } from './sortContracts'
import { standingOf, type Standing } from './standing'
import { timeLeft } from './timeLeft'

type Props = {
  contracts: Contract[]
  answers: Answer[]
  identity: string
  problemOf: (contract: Contract) => string | undefined // with taking in the answers to it
}

export function ContractList({ contracts, answers, identity, problemOf }: Props) {
  const [query, setQuery] = useState('')
  const names = useNames()

  if (contracts.length === 0)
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
  const { forYou, forOthers, done } = sortContracts(found, identity, answers)
  const entry = (contract: Contract): EntryProps => ({ contract, identity, standing: standingOf(contract, identity, answers), problem: problemOf(contract) })

  return (
    <>
      <SearchField label="Search contracts and people" value={query} onChange={setQuery} />
      {found.length === 0 && (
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
      <Rows name="Done" entries={done.map(entry)} />
    </>
  )
}

type EntryProps = { contract: Contract; identity: string; standing: Standing; problem?: string }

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

// Who has signed is the organizer's word here: of somebody else's contract it is given as a count, in their name, and only the
// opened one says who did
function SignedBy({ contract, identity, standing }: Pick<EntryProps, 'contract' | 'identity' | 'standing'>) {
  const { signed, signers, from } = contract
  const count = `${signed.length} of ${signers.length} signed`
  const isTheirWord = from !== identity
  return (
    <span className="fact">
      <SignerPictures {...contract} declined={standing.declined} isTheirWord={isTheirWord} />
      <span>{isTheirWord ? `${count}, says ${from}` : signed.length < signers.length ? count : signers.length === 1 ? 'Signed' : 'Signed by everybody'}</span>
    </span>
  )
}

function ForYou({ contract, identity, standing, problem }: EntryProps) {
  const review = standing.saidSigned ? 'Review' : 'Review and sign'
  return (
    <li className="card for-you">
      <h3>
        <bdi>{contract.title}</bdi>
      </h3>
      <Person odinId={contract.from} you={contract.from === identity}>
        <span className="person-note">{contract.from === identity ? 'You made it, and have not signed it' : standing.saidSigned ? 'says that you signed it, and you have not' : 'asks for your signature'}</span>
      </Person>
      <div className="facts">
        <Deadline contract={contract} standing={standing} />
        <SignedBy contract={contract} identity={identity} standing={standing} />
      </div>
      <Declined standing={standing} />
      {problem && <p className="bad">{problem}</p>}
      <a className="button filled" href={linkTo.contract(contract.fileId)} aria-label={`${review} ${contract.title}`}>
        {review}
      </a>
    </li>
  )
}

function Rows({ name, entries }: { name: string; entries: EntryProps[] }) {
  if (entries.length === 0) return null
  return (
    <section>
      <h2 className="section-title">{name}</h2>
      <ul className="rows">
        {entries.map((entry) => (
          <Row key={entry.contract.fileId} {...entry} />
        ))}
      </ul>
    </section>
  )
}

function Row({ contract, identity, standing, problem }: EntryProps) {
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
            <SignedBy contract={contract} identity={identity} standing={standing} />
            {contract.cancelled && <span className="fact bad">Cancelled {timeInWords(contract.cancelled.time)}</span>}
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

const Declined = ({ standing: { declined } }: Pick<EntryProps, 'standing'>) =>
  declined.length > 0 && (
    <span className="row-note bad">
      {declined.map((who, i) => (
        <Fragment key={who}>
          {i > 0 && ', '}
          <PersonName odinId={who} />
        </Fragment>
      ))}{' '}
      declined
    </span>
  )
