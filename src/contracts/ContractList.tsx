import { Fragment, useState, type ReactNode } from 'react'
import { isAnswerTo, isNotRead, reasonInWords, signedBy, type Answer, type Reason } from '../files/answerFile'
import type { Contract } from '../files/contractFile'
import { useNames } from '../people/people'
import { Person, PersonName } from '../people/Person'
import { Button, IconButton } from '../ui/Button'
import { Icon } from '../ui/Icon'
import { SearchField } from '../ui/SearchField'
import { linkTo } from '../usePage'
import { versionOf, type Checked } from './checkContracts'
import { timeInWords } from './deadline'
import { undeliveredInWords, type AllUndelivered, type Undelivered } from './delivery'
import { mustGo, rejectionsOf } from './rejectContract'
import { isContractFound } from './search'
import { SignerPictures } from './SignerPictures'
import { sortContracts } from './sortContracts'
import { notSignedYet, standingOf, type Known, type Standing } from './standing'
import { timeLeft } from './timeLeft'
import { effectInWords, notReadNow, signAgain, whatOrganizerDid } from './whereItStands'

type Props = {
  contracts: Contract[]
  answers: Answer[]
  identity: string
  checked: Checked // what is known by now of the contracts of others
  checking: boolean
  problemOf: (contract: Contract) => string | undefined // with taking in the answers to it
  undelivered: AllUndelivered // of what the reader sent
  onForget: (line: Answer) => void // of one that was rejected
  onSignOut: () => void
}

export function ContractList({ contracts: all, answers, identity, checked, checking, problemOf, undelivered, onForget, onSignOut }: Props) {
  const [query, setQuery] = useState('')
  const names = useNames()

  // The words of the list's own for somebody else's contract are not signed: of these there is the title, until it is checked
  const entries = all.filter((one) => !one.isLocked).map((contract): Entry => {
    const opened = checked.get(versionOf(contract, identity, answers))
    const isOwn = contract.from === identity
    const known = opened?.known ?? (isOwn ? contract : { ...contract, deadline: undefined })
    return {
      contract,
      title: opened && !isOwn ? opened.title || 'A contract without a title' : contract.title,
      known,
      // Whether one of the reader's own is closed is in its envelope alone, and only when everybody has signed
      isChecked: !!opened || (isOwn && notSignedYet(contract).length > 0),
      notTrusted: opened?.notTrusted ?? (isOwn ? contract.unreadable?.why : undefined),
      fails: opened && mustGo(contract, opened, identity, answers),
    }
  })
  const rejections = rejectionsOf(identity, all, answers)
  // Its organizer took it away, so there is nothing else of it
  const notRead = answers.filter((answer) => answer.from === identity && answer.answer === 'signed' && !answer.signed && !all.some((contract) => isAnswerTo(contract, answer)))

  if (all.length + rejections.length + notRead.length === 0)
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

  const isFound = (title: string, from: string, signers: string[] = []) => isContractFound(query, { title, from, signers }, names)
  const found = entries.filter(({ title, contract, known }) => isFound(title, contract.from, known.signers))
  const locked = all.filter((one) => one.isLocked && isFound(one.title, one.from))
  const foundNotRead = notRead.filter(() => isFound(signedByYou, identity))
  const foundRejected = rejections.filter(({ rejected }) => isFound(rejected!.title, rejected!.organizer))
  const { forYou, forOthers, done } = sortContracts(found.filter((one) => !one.fails), identity, answers)
  const entry = ({ contract, known, notTrusted, ...listed }: Entry): EntryProps => {
    const problem = notTrusted ? `Do not trust this contract. ${notTrusted}` : problemOf(contract)
    return { ...listed, contract, undelivered: undelivered.get(contract.fileId), identity, isKeptNotRead: isNotRead(signedBy(identity, contract, answers)), standing: standingOf(known, identity, answers), deadline: known.deadline, organizerDid: whatOrganizerDid(known), checking, problem }
  }

  return (
    <>
      <SearchField label="Search contracts and people" value={query} onChange={setQuery} />
      {found.length + foundRejected.length + locked.length + foundNotRead.length === 0 && (
        <p className="nothing-found" role="status">
          No results found for '{query.trim()}'
        </p>
      )}
      <Rows name="Can't be opened now" entries={[]}>
        {locked.map(({ fileId, title }) => (
          <li key={fileId} className="row with-button">
            <RowText title={title} />
            <Button kind="tonal" onClick={onSignOut}>
              Sign out and in again
            </Button>
          </li>
        ))}
        {foundNotRead.map(({ fileId }) => (
          <li key={fileId} className="row">
            <RowText title={signedByYou}>
              <span className="row-note">{notReadNow}</span>
            </RowText>
          </li>
        ))}
      </Rows>
      {forYou.length > 0 && (
        <section>
          <h2 className="section-title">Waiting for you</h2>
          <ul className="cards">
            {forYou.map((one) => (
              <ForYou key={one.contract.fileId} {...entry(one)} />
            ))}
          </ul>
        </section>
      )}
      <Rows name="Waiting for others" entries={forOthers.map(entry)} />
      <Rows name="Done" entries={done.map(entry)}>
        {found.map(
          ({ contract, title, fails }) =>
            fails && <Rejected key={contract.fileId} title={title} from={contract.from} says={`Is being rejected: ${reasonInWords(fails)}`} href={linkTo.contract(contract)} />,
        )}
        {foundRejected.map((line) => {
          const { title, organizer, reason } = line.rejected!
          return <Rejected key={line.contractId} title={title} from={organizer} says={`Rejected, and removed: ${reasonInWords(reason)}`} undelivered={undelivered.get(line.fileId)} onForget={() => onForget(line)} />
        })}
      </Rows>
    </>
  )
}

const signedByYou = 'A contract that you signed'

interface Entry {
  contract: Contract
  title: string
  known: Known
  isChecked: boolean
  notTrusted?: string
  fails?: Reason // it is being rejected
}

type EntryProps = {
  contract: Contract
  title: string
  deadline?: string
  identity: string
  standing: Standing
  organizerDid?: string
  isKeptNotRead: boolean // the reader signed it, and what they kept of it can't be read now
  isChecked: boolean // until then who signed is its organizer's word, and is not said
  checking: boolean
  undelivered?: Undelivered
  problem?: string
}

// Only what did not arrive: what is on its way is said on the contract itself
const NotDelivered = ({ undelivered }: { undelivered?: Undelivered }) =>
  undelivered &&
  undeliveredInWords(undelivered)
    .filter((one) => one.isStuck)
    .map(({ line }) => (
      <span key={line} className="row-note bad">
        {line}
      </span>
    ))

function Deadline({ deadline, standing: { overdue } }: Pick<EntryProps, 'deadline' | 'standing'>) {
  if (!deadline) return null
  return (
    <span className={overdue ? 'fact bad' : 'fact'}>
      <Icon name="event" size={18} />
      {overdue ? 'Overdue' : timeLeft(deadline)}
      <span className="fact-more">{timeInWords(deadline)}</span>
    </span>
  )
}

// Whether it is in effect, and who has signed, as it was checked
function Effect({ contract: { from }, identity, standing, isChecked, checking }: Pick<EntryProps, 'contract' | 'identity' | 'standing' | 'isChecked' | 'checking'>) {
  if (!standing.signers.length) return null
  const effect = isChecked ? effectInWords(from, identity, standing) : undefined
  return (
    <span className="fact effect">
      {isChecked && <SignerPictures signers={standing.signers} />}
      <span>{effect ?? (checking ? 'Checking…' : 'Could not be checked now')}</span>
    </span>
  )
}

function ForYou({ contract, title, deadline, identity, standing, undelivered, problem, ...more }: EntryProps) {
  const { close } = standing.may
  const what = close ? 'Review and close' : 'Review and sign'
  return (
    <li className="card for-you">
      <h3>
        <bdi>{title}</bdi>
      </h3>
      <Person odinId={contract.from} you={contract.from === identity}>
        <span className="person-note">{contract.from !== identity ? 'asks for your signature' : close ? 'You made it' : 'You made it, and have not signed it'}</span>
      </Person>
      <div className="facts">
        <Deadline deadline={deadline} standing={standing} />
        <Effect contract={contract} identity={identity} standing={standing} {...more} />
      </div>
      {close && <p>Close the contract: it takes effect then, and nobody can withdraw any more.</p>}
      {standing.signAgain && <p>{signAgain}</p>}
      <Declined standing={standing} />
      <NotDelivered undelivered={undelivered} />
      {problem && <p className="bad">{problem}</p>}
      <a className="button filled" href={linkTo.contract(contract)} aria-label={`${what} ${title}`}>
        {what}
      </a>
    </li>
  )
}

function Rows({ name, entries, children = [] }: { name: string; entries: EntryProps[]; children?: ReactNode[] }) {
  if (entries.length + children.flat().filter(Boolean).length === 0) return null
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

function Row({ contract, title, deadline, identity, standing, organizerDid, isKeptNotRead, undelivered, problem, ...more }: EntryProps) {
  const { answered, is } = standing
  return (
    <li>
      <a className="row" href={linkTo.contract(contract)}>
        <span className="row-text">
          <span className="row-title">
            <bdi>{title}</bdi>
          </span>
          <span className="row-from">{contract.from === identity ? 'From you' : <>From <PersonName odinId={contract.from} /></>}</span>
          <span className="facts">
            <Effect contract={contract} identity={identity} standing={standing} {...more} />
            {contract.cancelled &&
              (is === 'cancelled' ? (
                <span className="fact bad">Cancelled {timeInWords(contract.cancelled.time)}</span>
              ) : (
                <span className="fact">{contract.from} says it is cancelled</span>
              ))}
            {is === 'waiting for others' && <Deadline deadline={deadline} standing={standing} />}
          </span>
          <Declined standing={standing} />
          {organizerDid && <span className="row-note">{organizerDid} This is what you signed.</span>}
          {isKeptNotRead && <span className="row-note">{notReadNow}</span>}
          {answered === 'signed' && !isKeptNotRead && <span className="row-note">You sent your signature. It shows when {contract.from} opens this app</span>}
          {answered === 'declined' && <span className="row-note">You declined</span>}
          {standing.withdrewTooLate && <span className="row-note">You withdrew your signature, and it was closed all the same</span>}
          {answered === 'withdrawn' && <span className="row-note">You withdrew your signature</span>}
          <NotDelivered undelivered={undelivered} />
          {problem && <span className="row-note bad">{problem}</span>}
        </span>
        <Icon name="arrowRight" />
      </a>
    </li>
  )
}

const RowText = ({ title, children }: { title: string; children?: ReactNode }) => (
  <span className="row-text">
    <span className="row-title">
      <bdi>{title}</bdi>
    </span>
    {children}
  </span>
)

type RejectedProps = { title: string; from: string; says: string; undelivered?: Undelivered; href?: string; onForget?: () => void }

// A contract that fails a check: as long as it is there it can be opened, and then its line can be taken away
function Rejected({ title, from, says, undelivered, href, onForget }: RejectedProps) {
  const text = (
    <RowText title={title}>
      <span className="row-from">
        From <PersonName odinId={from} />
      </span>
      <span className="row-note bad">{says}</span>
      <NotDelivered undelivered={undelivered} />
    </RowText>
  )
  if (!href)
    return (
      <li className="row">
        {text}
        <IconButton icon="close" label={`Remove ${title} from the list`} onClick={onForget} />
      </li>
    )
  return (
    <li>
      <a className="row" href={href}>
        {text}
        <Icon name="arrowRight" />
      </a>
    </li>
  )
}

const Those = ({ who, did }: { who: string[]; did: string }) =>
  who.length > 0 && (
    <span className="row-note bad">
      {who.map((one, i) => (
        <Fragment key={one}>
          {i > 0 && ', '}
          <PersonName odinId={one} />
        </Fragment>
      ))}{' '}
      {did}
    </span>
  )

const Declined = ({ standing: { declined, withdrew, rejected } }: Pick<EntryProps, 'standing'>) => (
  <>
    <Those who={declined} did="declined" />
    <Those who={withdrew} did="withdrew their signature" />
    {rejected.map(({ identity: who, reason }) => (
      <span key={who} className="row-note bad">
        The app of <PersonName odinId={who} /> rejected it: {reasonInWords(reason)}
      </span>
    ))}
  </>
)
