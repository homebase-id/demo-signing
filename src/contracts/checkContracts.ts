import { getPublicSigningKey } from '@homebase-id/js-lib/auth'
import { clientFor } from '../auth/auth'
import { askWhoIsReady } from '../connections/signers'
import type { CurrentKeyOf } from '../envelope'
import type { Answer } from '../files/answerFile'
import type { Contract } from '../files/contractFile'
import { contractReader, type Listed } from '../files/drive'
import { askWhoSigned, openContract, type OpenedContract } from './openContract'
import { mustGo, rejectContract } from './rejectContract'

// Behind the list that is shown, every contract from somebody else is checked: all but its documents, which may be 500 MB and
// are checked when they are shown. One that fails for certain is rejected and removed

// So many envelopes are read at once
const atOnce = 4

// By the version: another one is checked anew
export type Checked = ReadonlyMap<string, OpenedContract>
export const versionOf = ({ fileId, versionTag }: Pick<Contract, 'fileId' | 'versionTag'>) => `${fileId} ${versionTag}`

export interface On {
  checked: (contract: Contract, opened: OpenedContract) => void // as far as it is known by then
  rejected: (contract: Contract, line: Answer) => void // it is gone, and that is what stays
}

// Everything was found out: a server that was not reached is asked again with the next reading
const isChecked = ({ known: { signatures = {} } }: OpenedContract) => !Object.values(signatures).some((is) => is === 'not checked' || is === 'checking')

const once = <Answered>(ask: (who: string) => Promise<Answered>) => {
  const asked = new Map<string, Promise<Answered>>()
  return (who: string) => asked.get(who) ?? asked.set(who, ask(who)).get(who)!
}

// For one identity, while the page is loaded: a version that was checked is not read again
export function contractChecks(identity: string, on: On) {
  const done = new Map<string, OpenedContract>()
  const underWay = new Set<string>()

  async function check(contract: Contract, publishedKeyOf: CurrentKeyOf, whenRead: () => void): Promise<OpenedContract> {
    let opened = await openContract(contract, undefined, contractReader(clientFor(identity), contract), identity).finally(whenRead)
    const show = (now: OpenedContract) => on.checked(contract, (opened = now))
    show(opened)
    await askWhoSigned(opened, publishedKeyOf, show)
    return opened
  }

  // After each reading of the list. What goes wrong with one leaves the others, and is tried again with the next reading
  return async ({ contracts, answers }: Listed): Promise<void> => {
    // Each identity is asked once in a reading: for its key, and whether it can be sent to
    const publishedKeyOf = once(getPublicSigningKey)
    const sendTo = once((organizer) => askWhoIsReady(clientFor(identity), [organizer]))

    const one = async (contract: Contract, whenRead: () => void) => {
      const version = versionOf(contract)
      const opened = done.get(version) ?? (await check(contract, publishedKeyOf, whenRead))
      if (isChecked(opened)) done.set(version, opened)
      const reason = mustGo(contract, opened, identity, answers)
      const line = reason && (await rejectContract(identity, contract, reason, sendTo))
      if (line) on.rejected(contract, line)
    }

    const toCheck = contracts.filter((contract) => contract.from !== identity && !underWay.has(versionOf(contract)))
    const all: Promise<void>[] = []
    // A place is free again when the envelope is read, and not only when everybody has answered
    const next = async (): Promise<void> => {
      const contract = toCheck.shift()
      if (!contract) return
      underWay.add(versionOf(contract))
      await new Promise<void>((read) => {
        const work = one(contract, read)
          .catch((e) => console.error(`The contract ${contract.fileId} was not checked, or not removed:`, e))
          .finally(() => {
            underWay.delete(versionOf(contract))
            read()
          })
        all.push(work)
      })
      return next()
    }
    await Promise.all(Array.from({ length: atOnce }, next))
    await Promise.all(all)
  }
}
