import { clientFor } from '../auth/auth'
import { askWhoIsReady } from '../connections/signers'
import { isAnswerTo, signedBy, type Answer, type Reason } from '../files/answerFile'
import type { Contract } from '../files/contractFile'
import { deleteAnswer, deleteContract, readContract, readOwnAnswers, storeRejection, type SendTo } from '../files/drive'
import { inTurn } from './inTurn'
import type { OpenedContract } from './openContract'

// Which check it fails, when it is one to reject. Never one of the reader's own, or one they signed. What could not be checked
// now has failed nothing
export const mustGo = (contract: Contract, opened: OpenedContract, reader: string, answers: Answer[]): Reason | undefined =>
  contract.from === reader || signedBy(reader, contract, answers) ? undefined : opened.fails

const isRejection = (answer: Answer) => answer.answer === 'rejected'
type Named = Pick<Contract, 'uniqueId' | 'from'>
const isRejectionOf = (contract: Named, answer: Answer) => isAnswerTo(contract, answer) && answer.rejected?.organizer === contract.from

// One that is there all the same stopped halfway, or came again
export const rejectedBefore = (reader: string, contract: Named, answers: Answer[]): Answer | undefined =>
  answers.find((answer) => answer.from === reader && isRejectionOf(contract, answer))

/**
 * Rejects the version that was checked, and gives the answer that says so; none when there is another version by now, or the
 * reader signed it in another tab: that is looked at before the answer is written, and before anything is deleted. The answer
 * goes first: what stops after it is rejected again with the next reading, without a second one.
 */
export const rejectContract = (
  identity: string,
  contract: Contract,
  reason: Reason,
  sendToThem = (organizer: string): Promise<SendTo> => askWhoIsReady(clientFor(identity), [organizer]),
): Promise<Answer | undefined> =>
  inTurn(async () => {
    const client = clientFor(identity)
    const asItIs = async () => {
      const [answers, now] = await Promise.all([readOwnAnswers(client, contract), readContract(client, contract)])
      return { line: answers.find((answer) => isRejectionOf(contract, answer)), now, stays: !!signedBy(identity, contract, answers) || (!!now && now.versionTag !== contract.versionTag) }
    }
    const sendTo = await sendToThem(contract.from)
    const before = await asItIs()
    if (before.stays) return undefined
    if (before.now && !before.line) await storeRejection(client, contract, reason, sendTo)

    const { line, now, stays } = await asItIs()
    if (stays && !before.line && line) await deleteAnswer(client, line)
    if (stays) return undefined
    if (now) await deleteContract(client, contract)
    return line
  })

// What stays of those that were rejected, one line for each: two tabs may have written one each. None while the contract is there
export function rejectionsOf(reader: string, contracts: Contract[], answers: Answer[]): Answer[] {
  const own = answers.filter((answer) => answer.from === reader && isRejection(answer))
  const isFirst = (one: Answer, i: number) => own.findIndex((other) => isAnswerTo({ uniqueId: one.contractId }, other) && other.rejected?.organizer === one.rejected?.organizer) === i
  return own.filter((one, i) => isFirst(one, i) && !contracts.some((contract) => isRejectionOf(contract, one)))
}

// At the reader only: the organizer has their own copy
export const forgetRejection = (identity: string, { contractId }: Answer): Promise<void> =>
  inTurn(async () => {
    const client = clientFor(identity)
    const own = await readOwnAnswers(client, { uniqueId: contractId })
    for (const one of own.filter(isRejection)) await deleteAnswer(client, one)
  })
