import type { Contract } from '../files/contractFile'
import { linkTo } from '../usePage'
import { timeInWords } from './deadline'
import { isOverdue, sortContracts } from './sortContracts'

export function ContractList({ contracts, identity }: { contracts: Contract[]; identity: string }) {
  if (contracts.length === 0) return <p>No contracts yet. One that somebody sends you is listed here, and so is each one you make.</p>

  const { forYou, forOthers, done } = sortContracts(contracts, identity)
  return (
    <>
      <Group name="Waiting for you" none="Nothing waits for you." contracts={forYou} identity={identity} />
      <Group name="Waiting for others" none="Nothing waits for others." contracts={forOthers} identity={identity} />
      <Group name="Done" none="Nothing is done yet." contracts={done} identity={identity} />
    </>
  )
}

function Group({ name, none, contracts, identity }: { name: string; none: string; contracts: Contract[]; identity: string }) {
  return (
    <>
      <h3>{name}</h3>
      {contracts.length === 0 ? (
        <p className="note">{none}</p>
      ) : (
        <ul className="contracts">
          {contracts.map((contract) => (
            <li key={contract.fileId}>
              <a className="contract-title" href={linkTo.contract(contract.fileId)}>
                {contract.title}
              </a>
              <p className="note">
                From {contract.from === identity ? 'you' : <span className="who">{contract.from}</span>}
                {contract.deadline && <>, to be signed by {timeInWords(contract.deadline)}</>}
                {isOverdue(contract) && <strong className="bad">, overdue</strong>}
              </p>
              <p className="note">
                {contract.signed.length === 0 ? (
                  <>Nobody has signed yet</>
                ) : (
                  <>
                    Signed by <span className="who">{contract.signed.join(', ')}</span>
                  </>
                )}{' '}
                ({contract.signed.length} of {contract.signers.length})
              </p>
            </li>
          ))}
        </ul>
      )}
    </>
  )
}
