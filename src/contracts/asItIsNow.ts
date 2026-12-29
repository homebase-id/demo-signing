import { getPublicSigningKey } from '@homebase-id/js-lib/auth'
import { clientFor } from '../auth/auth'
import { askForKey } from '../check/checkEnvelope'
import type { EnvelopeSignature, SignedEnvelope } from '../envelope'
import { signedBy } from '../files/answerFile'
import type { Contract } from '../files/contractFile'
import { contractReader, readContract, readOwnAnswers } from '../files/drive'
import { ContractChanged, NotDone } from '../files/refusal'
import { openContract, type OpenedContract } from './openContract'
import { standingOf } from './standing'

// The contract as it is by now, and what the reader answered: what is on the screen was read before, and other tabs, devices and
// its organizer go on meanwhile. Whoever calls these has the turn (inTurn)

// again: those who have to sign again, which the contract does not say itself
export async function asItIsNow(identity: string, read: Contract, again: string[] = []) {
  const client = clientFor(identity)
  const [contract, answers] = await Promise.all([readContract(client, read), readOwnAnswers(client, read)])
  if (!contract) throw new NotDone('It is not among your contracts any more.')
  const signed = contract.signed.filter((signer) => !again.includes(signer))
  return { contract, answers, ...standingOf({ ...contract, signed }, identity, answers) }
}

// The same, when it can still be answered
export async function toAnswerNow(identity: string, read: Contract): Promise<Contract> {
  const { contract, answers } = await asItIsNow(identity, read)
  const kept = signedBy(identity, contract, answers)
  if (kept && !(await isOld(kept.signature as EnvelopeSignature | undefined))) throw new ContractChanged('You have signed already.')
  if (contract.cancelled) throw new ContractChanged(`${contract.from} cancelled it in the meantime.`)
  return contract
}

// With another key than the reader publishes now: that does not count, and they sign again
const isOld = async (signature: EnvelopeSignature | undefined): Promise<boolean> => !!signature && (await askForKey(getPublicSigningKey, signature)).is === 'another'

// Right before a signature is made: that it is over what the reader was shown, whatever signatures came to it since
export async function toSignNow(identity: string, read: Contract, { dataHash }: OpenedContract): Promise<{ contract: Contract; envelope: SignedEnvelope }> {
  const contract = await toAnswerNow(identity, read)
  const now = await openContract(contract, contractReader(clientFor(identity), contract), identity)
  if (now.notTrusted || now.dataHash !== dataHash) throw new ContractChanged(`${contract.from} changed it in the meantime.`)
  const theirs = now.envelope!.Signatures.find((signature) => signature.Identity === identity)
  if (theirs && !(await isOld(theirs))) throw new ContractChanged('You have signed already.')
  return { contract, envelope: now.envelope! }
}
