import type { Answer } from '../files/answerFile'
import type { Contract } from '../files/contractFile'
import { linkTo } from '../usePage'
import { timeInWords } from './deadline'
import { sortContracts } from './sortContracts'
import { standingOf } from './standing'

type Props = {
  contracts: Contract[]
  answers: Answer[]
  identity: string
  problemOf: (contract: Contract) => string | undefined // with taking in the answers to it
}

export function ContractList({ contracts, ...props }: Props) {
  if (contracts.length === 0) return <p>No contracts yet. One that somebody sends you is listed here, and so is each one you make.</p>

  const { forYou, forOthers, done } = sortContracts(contracts, props.identity, props.answers)
  return (
    <>
      <Group name="Waiting for you" none="Nothing waits for you." contracts={forYou} {...props} />
      <Group name="Waiting for others" none="Nothing waits for others." contracts={forOthers} {...props} />
      <Group name="Done" none="Nothing is done yet." contracts={done} {...props} />
    </>
  )
}

function Group({ name, none, contracts, answers, identity, problemOf }: Props & { name: string; none: string }) {
  return (
    <>
      <h3>{name}</h3>
      {contracts.length === 0 ? (
        <p className="note">{none}</p>
      ) : (
        <ul className="contracts">
          {contracts.map((contract) => (
            <Entry key={contract.fileId} contract={contract} answers={answers} identity={identity} problem={problemOf(contract)} />
          ))}
        </ul>
      )}
    </>
  )
}

type EntryProps = Pick<Props, 'answers' | 'identity'> & { contract: Contract; problem?: string }

function Entry({ contract, answers, identity, problem }: EntryProps) {
  const { overdue, answered, declined } = standingOf(contract, identity, answers)
  return (
    <li>
      <a className="contract-title" href={linkTo.contract(contract.fileId)}>
        {contract.title}
      </a>
      <p className="note">
        From {contract.from === identity ? 'you' : <span className="who">{contract.from}</span>}
        {contract.deadline && <>, to be signed by {timeInWords(contract.deadline)}</>}
        {overdue && <strong className="bad">, overdue</strong>}
      </p>
      {contract.cancelled && (
        <p className="note">
          <strong className="bad">Cancelled</strong> {timeInWords(contract.cancelled.time)}
        </p>
      )}
      <p className="note">
        {contract.signed.length === 0 ? (
          <>Nobody has signed{!contract.cancelled && ' yet'}</>
        ) : (
          <>
            Signed by <span className="who">{contract.signed.join(', ')}</span>
          </>
        )}{' '}
        ({contract.signed.length} of {contract.signers.length})
      </p>
      {declined.length > 0 && (
        <p className="note bad">
          Declined by <span className="who">{declined.join(', ')}</span>
        </p>
      )}
      {answered === 'signed' && (
        <p className="note">
          You signed it. <span className="who">{contract.from}</span> has not added your signature yet
        </p>
      )}
      {answered === 'declined' && <p className="note">You declined</p>}
      {problem && <p className="note bad">{problem}</p>}
    </li>
  )
}
