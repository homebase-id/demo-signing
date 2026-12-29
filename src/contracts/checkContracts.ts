import { getPublicSigningKey } from '@homebase-id/js-lib/auth'
import { clientFor } from '../auth/auth'
import { askWhoIsReady } from '../connections/signers'
import type { CurrentKeyOf } from '../envelope'
import { isNotRead, signedBy, type Answer, type Reason } from '../files/answerFile'
import { contractChange, type Contract } from '../files/contractFile'
import { contractReader, keep, type Listed, type SendTo } from '../files/drive'
import { inTurn } from './inTurn'
import { askWhoSigned, openContract, type OpenedContract } from './openContract'
import { sendChange } from './organizeContract'
import { mustGo, rejectContract } from './rejectContract'
import { isSettled, notSignedYet } from './standing'

// Behind the list that is shown, every contract is checked that is not complete: all but its documents, which may be 500 MB and
// are checked when they are shown. One from somebody else that fails for certain is rejected and removed, and is made the reader's
// own when everybody has signed it

// So many envelopes are read at once
const atOnce = 4

// By the version: another one is checked anew, and so is one that the reader signed since, as what they signed may be another
export type Checked = ReadonlyMap<string, OpenedContract>
export const versionOf = (contract: Contract, reader: string, answers: Answer[]) =>
  `${contract.fileId} ${contract.versionTag} ${signedBy(reader, contract, answers)?.fileId ?? ''}`

export interface On {
  checked: (version: string, opened: OpenedContract) => void // as far as it is known by then
  rejected: (contract: Contract, line: Answer | undefined) => void // it is gone, and that is what stays; or it is another one by now
  notRejected: (contract: Contract, why: unknown) => void // it is there still, and is rejected again with the next reading
}

const once = <Answered>(ask: (who: string) => Promise<Answered>) => {
  const asked = new Map<string, Promise<Answered>>()
  return (who: string) => asked.get(who) ?? asked.set(who, ask(who)).get(who)!
}

// For one identity, while the page is loaded: a version that was read is not read again. Whose the signatures are is asked with each
// reading: somebody may have another key by then
export function contractChecks(identity: string, on: On) {
  const done = new Map<string, OpenedContract>()
  const underWay = new Set<string>()

  const reject = (contract: Contract, reason: Reason, sendTo?: (organizer: string) => Promise<SendTo>) =>
    rejectContract(identity, contract, reason, sendTo).then(
      (line) => on.rejected(contract, line),
      (e) => on.notRejected(contract, e),
    )

  // Who sent it can change or delete it no more then. When that fails the next reading does it
  const makeOwn = (contract: Contract) =>
    inTurn(() => keep(clientFor(identity), contract, contractChange(contract, {}).metadata)).catch((e) =>
      console.error(`The contract ${contract.fileId} is not the reader's own yet:`, e),
    )

  // All of them, when it was not known before: an identity was not reached when the last signature was taken in
  const noteComplete = (contract: Contract, signed: string[]) =>
    inTurn(() => sendChange(identity, contract, { signed })).catch((e) => console.error(`That everybody signed the contract ${contract.fileId} is not stored yet:`, e))

  async function check(contract: Contract, answers: Answer[], publishedKeyOf: CurrentKeyOf, whenRead: () => void): Promise<OpenedContract> {
    const version = versionOf(contract, identity, answers)
    const kept = signedBy(identity, contract, answers)
    const before = done.get(version)
    const opened = before ?? (await openContract(contract, contractReader(clientFor(identity), contract), identity, kept))
    whenRead()
    // Of the reader's own nothing is said to be checked: the list has what their app wrote until more is known
    const show = contract.from === identity ? undefined : (now: OpenedContract) => on.checked(version, now)
    if (!before) show?.(opened)
    const now = await askWhoSigned(opened, publishedKeyOf, show)
    on.checked(version, now)
    if (!isNotRead(kept)) done.set(version, now)
    return now
  }

  // After each reading of the list. What goes wrong with one leaves the others, and is tried again with the next reading
  const checkAll = async ({ contracts, answers }: Listed): Promise<void> => {
    // Each identity is asked once in a reading: for its key, and whether it can be sent to
    const publishedKeyOf = once(getPublicSigningKey)
    const sendTo = once((organizer) => askWhoIsReady(clientFor(identity), [organizer]))

    const one = async (contract: Contract, whenRead: () => void) => {
      const opened = await check(contract, answers, publishedKeyOf, whenRead)
      const reason = mustGo(contract, opened, identity, answers)
      if (reason) await reject(contract, reason, sendTo)
      else if (isSettled(opened.known) && !opened.isComplete) await (contract.from === identity ? noteComplete(contract, opened.known.signed) : makeOwn(contract))
    }

    const toCheck = contracts
      .filter((contract) => !contract.isLocked && !(contract.from === identity && notSignedYet(contract).length === 0))
      .map((contract) => ({ contract, version: versionOf(contract, identity, answers) }))
      .filter(({ version }) => !underWay.has(version))
    const all: Promise<void>[] = []
    // A place is free again when the envelope is read, and not only when everybody has answered
    const next = async (): Promise<void> => {
      const { contract, version } = toCheck.shift() ?? {}
      if (!contract || !version) return
      underWay.add(version)
      await new Promise<void>((read) => {
        const work = one(contract, read)
          .catch((e) => console.error(`The contract ${contract.fileId} was not checked:`, e))
          .finally(() => {
            underWay.delete(version)
            read()
          })
        all.push(work)
      })
      return next()
    }
    await Promise.all(Array.from({ length: atOnce }, next))
    await Promise.all(all)
  }

  // What the page of a contract finds out with its documents: that is known of the version from then on
  const fails = (contract: Contract, opened: OpenedContract): Promise<void> => {
    const version = versionOf(contract, identity, [])
    done.set(version, opened)
    on.checked(version, opened)
    return reject(contract, opened.fails!)
  }
  return { checkAll, fails }
}
