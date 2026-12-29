import { getPublicSigningKey } from '@homebase-id/js-lib/auth'
import { clientFor } from '../auth/auth'
import { askWhoIsReady } from '../connections/signers'
import type { CurrentKeyOf } from '../envelope'
import { signedBy, type Answer, type Reason } from '../files/answerFile'
import { contractChange, isOwn, type Contract } from '../files/contractFile'
import { contractReader, keep, type Listed, type SendTo } from '../files/drive'
import { inTurn } from './inTurn'
import { askWhoSigned, isAllChecked, openContract, type OpenedContract } from './openContract'
import { mustGo, rejectContract } from './rejectContract'
import { isSettled } from './standing'

// Behind the list that is shown, every contract from somebody else is checked: all but its documents, which may be 500 MB and
// are checked when they are shown. One that fails for certain is rejected and removed, and one that everybody has signed is made the
// reader's own

// So many envelopes are read at once
const atOnce = 4

// By the version: another one is checked anew, and so is one that the reader signed since, as what they signed may be another
export type Checked = ReadonlyMap<string, OpenedContract>
export const versionOf = (contract: Contract, reader: string, answers: Answer[]) =>
  `${contract.fileId} ${contract.versionTag} ${signedBy(reader, contract, answers) ? 'signed' : ''}`

export interface On {
  checked: (version: string, opened: OpenedContract) => void // as far as it is known by then
  rejected: (contract: Contract, line: Answer | undefined) => void // it is gone, and that is what stays; or it is another one by now
  notRejected: (contract: Contract, why: unknown) => void // it is there still, and is rejected again with the next reading
}

const once = <Answered>(ask: (who: string) => Promise<Answered>) => {
  const asked = new Map<string, Promise<Answered>>()
  return (who: string) => asked.get(who) ?? asked.set(who, ask(who)).get(who)!
}

// For one identity, while the page is loaded: a version that was checked is not read again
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

  async function check(contract: Contract, answers: Answer[], publishedKeyOf: CurrentKeyOf, whenRead: () => void): Promise<OpenedContract> {
    let opened = await openContract(contract, contractReader(clientFor(identity), contract), identity, signedBy(identity, contract, answers)).finally(whenRead)
    const show = (now: OpenedContract) => on.checked(versionOf(contract, identity, answers), (opened = now))
    show(opened)
    await askWhoSigned(opened, publishedKeyOf, show)
    return opened
  }

  // After each reading of the list. What goes wrong with one leaves the others, and is tried again with the next reading
  const checkAll = async ({ contracts, answers }: Listed): Promise<void> => {
    // Each identity is asked once in a reading: for its key, and whether it can be sent to
    const publishedKeyOf = once(getPublicSigningKey)
    const sendTo = once((organizer) => askWhoIsReady(clientFor(identity), [organizer]))

    const one = async (contract: Contract, version: string, whenRead: () => void) => {
      const opened = done.get(version) ?? (await check(contract, answers, publishedKeyOf, whenRead))
      if (isAllChecked(opened)) done.set(version, opened)
      const reason = mustGo(contract, opened, identity, answers)
      if (reason) await reject(contract, reason, sendTo)
      else if (isSettled(opened.known) && !isOwn(contract)) await makeOwn(contract)
    }

    const toCheck = contracts
      .filter((contract) => contract.from !== identity)
      .map((contract) => ({ contract, version: versionOf(contract, identity, answers) }))
      .filter(({ version }) => !underWay.has(version))
    const all: Promise<void>[] = []
    // A place is free again when the envelope is read, and not only when everybody has answered
    const next = async (): Promise<void> => {
      const { contract, version } = toCheck.shift() ?? {}
      if (!contract || !version) return
      underWay.add(version)
      await new Promise<void>((read) => {
        const work = one(contract, version, read)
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
