import { clientFor } from '../auth/auth'
import { askWhoIsReady } from '../connections/signers'
import { hasSigned, isAnswerTo, type Answer, type Reason } from '../files/answerFile'
import type { Contract } from '../files/contractFile'
import { deleteAnswer, deleteContract, readContract, readOwnAnswers, storeRejection, type SendTo } from '../files/drive'
import { inTurn } from './inTurn'
import type { OpenedContract } from './openContract'

// A contract from somebody else that fails a check is not shown with a warning: it is rejected, and removed. Its organizer is
// told which check it was, by an answer that the reader keeps too, as the one line that stays of it

// Which check it fails, when it is one to reject. Never one of the reader's own, or one they signed: a bad change of that is
// shown, with why. What could not be checked now has failed nothing
export const mustGo = (contract: Contract, opened: OpenedContract, reader: string, answers: Answer[]): Reason | undefined =>
  contract.from === reader || hasSigned(reader, contract, answers) ? undefined : opened.fails

const isRejection = (answer: Answer) => answer.answer === 'rejected'

/**
 * Rejects the version that was checked. The answer is written first: when it stops after that, the contract is there still,
 * and is checked and rejected again with the next reading, without a second answer. Looked at just before it is deleted: the
 * reader may have signed it in another tab by then, or its organizer sent another version, and then it stays. Gives the
 * answer; none when the contract stays.
 */
export const rejectContract = (
  identity: string,
  contract: Contract,
  reason: Reason,
  sendToThem = (organizer: string): Promise<SendTo> => askWhoIsReady(clientFor(identity), [organizer]),
): Promise<Answer | undefined> =>
  inTurn(async () => {
    const client = clientFor(identity)
    const answers = await readOwnAnswers(client, contract)
    if (hasSigned(identity, contract, answers)) return undefined
    if (!answers.some(isRejection)) await storeRejection(client, contract, reason, await sendToThem(contract.from))

    const [now, current] = await Promise.all([readOwnAnswers(client, contract), readContract(client, contract)])
    const line = now.find(isRejection)
    const isAnother = !!current && current.versionTag !== contract.versionTag
    if (isAnother || hasSigned(identity, contract, now)) {
      if (!answers.some(isRejection) && line) await deleteAnswer(client, line)
      return undefined
    }
    if (current) await deleteContract(client, contract)
    return line
  })

// What stays of those that were rejected, one line for each: two tabs may have written one each. None while the contract is
// there: it stopped halfway and is rejected again, or it came again and is a good one now
export function rejectionsOf(reader: string, contracts: Contract[], answers: Answer[]): Answer[] {
  const own = answers.filter((answer) => answer.from === reader && isRejection(answer))
  const isFirst = (one: Answer, i: number) => own.findIndex((other) => isAnswerTo({ uniqueId: one.contractId }, other)) === i
  return own.filter((one, i) => isFirst(one, i) && !contracts.some((contract) => isAnswerTo(contract, one)))
}

// The line goes, at the reader only: the organizer has their own copy
export const forgetRejection = (identity: string, { contractId }: Answer): Promise<void> =>
  inTurn(async () => {
    const client = clientFor(identity)
    const own = await readOwnAnswers(client, { uniqueId: contractId })
    for (const one of own.filter(isRejection)) await deleteAnswer(client, one)
  })
