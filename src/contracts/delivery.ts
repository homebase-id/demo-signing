import { clientFor } from '../auth/auth'
import { askSigner, sendToOf, type SignerAnswer } from '../connections/signers'
import { lastAnswerOf, type Answer } from '../files/answerFile'
import type { Contract } from '../files/contractFile'
import { answered, arrivalsOf, asksToSign, documentsOf, sendAgain, stillWaits, type Arrival, type Listed, type SentFile } from '../files/drive'
import { inTurn, turns } from './inTurn'
import { rejectionsOf } from './rejectContract'

// Sent means arrived. What the identity answers to an upload is only that the file waits to be sent. This looks what became of the files that this
// identity sent, says so, and sends again what did not arrive. It is the one place that knows

// What of a contract of the reader's own, or of their answer to somebody else's, is not known to have arrived
export interface Undelivered {
  answer?: Answer['answer']
  to: Record<string, string | undefined> // why it did not arrive, as the end of a sentence. Undefined while it is on its way
}
// By the file id of the contract, or of the answer that says that it was rejected
export type AllUndelivered = ReadonlyMap<string, Undelivered>

interface Sent extends SentFile {
  of: string // as above
  answer?: Answer['answer']
  to: (arrivals: Map<string, Arrival>) => string[]
  notification: (who: string, arrival?: Arrival) => string | undefined // as it had when it was sent
}

const few = 4
const aFewSeconds = 5000

// What each gives, in their order
async function aFewAtATime<One, Given>(all: One[], work: (one: One) => Promise<Given>): Promise<Given[]> {
  const given: Given[] = []
  const rest = [...all.entries()]
  const next = async () => {
    for (let one = rest.shift(); one; one = rest.shift()) given[one[0]] = await work(one[1])
  }
  await Promise.all(Array.from({ length: few }, next))
  return given
}

const isFromSomebodyElse = (contract: Contract, identity: string) => contract.from !== identity
const othersOn = ({ signers }: Contract, identity: string) => signers.filter((who) => who !== identity)

// A contract is sent to everybody on it, and the documents before it
function contractSent(contract: Contract, identity: string): Sent {
  const { uniqueId: contractId, fileId, versionTag, signed, reminded, cancelled } = contract
  // Of who has signed nothing is asked, and who has had it was asked before
  const notification = (who: string, before?: Arrival) =>
    cancelled || signed.includes(who) ? undefined : !before?.version ? asksToSign(identity) : reminded && stillWaits(identity)
  return { is: 'contract', contractId, fileId, versionTag, of: fileId, to: () => othersOn(contract, identity), notification }
}

const answerSent = ({ fileId, contractId, answer }: Answer, of: string, to: Sent['to'], notification?: string): Sent => ({
  is: 'answer', contractId, fileId, of, answer, to, notification: () => notification,
})

// The last answer to each contract counts, and the last withdrawal, without which a signature given after it would be a second one. Those before are
// nothing any more. Somebody else can send a contract of the same id: an answer goes again only to who it was sent to. A rejection may have been
// sent to nobody, as it is stored all the same
function answersSent({ contracts, answers }: Listed, identity: string): Sent[] {
  const given = answers.filter((one) => one.answer !== 'rejected')
  return [
    ...contracts.filter((one) => isFromSomebodyElse(one, identity)).flatMap((contract) => {
      const last = [given, given.filter((one) => one.answer === 'withdrawn')].map((all) => lastAnswerOf(identity, contract, all)).filter((one) => one !== undefined)
      return [...new Set(last)].map((one) => answerSent(one, contract.fileId, (arrivals) => [contract.from].filter((who) => arrivals.has(who)), answered(identity)))
    }),
    ...rejectionsOf(identity, contracts, answers).map((line) => answerSent(line, line.fileId, () => [line.rejected!.organizer])),
  ]
}

const cannotBeSentTo: Record<Exclude<SignerAnswer['is'], 'ready'>, string> = {
  'no app': 'they do not have the app any more',
  'not to be sent to': 'they do not let you send it to them any more',
  'not reached': 'they cannot be reached now, and it is tried again later',
}

// For one identity, while the page is loaded: what has arrived is not asked about again. Gives what is called with each reading of the list,
// which there is after everything that sends something
export function deliveries(identity: string, show: (undelivered: AllUndelivered) => void): (list: Listed) => Promise<void> {
  const arrived = new Set<string>()
  const oneAtATime = turns() // two that look at once would each send it again
  let latest = 0

  // The documents of a contract and an answer have one version: only a changed contract is to arrive anew
  const nameOf = ({ is, contractId, fileId, versionTag }: Pick<Sent, 'is' | 'contractId' | 'fileId' | 'versionTag'>) =>
    is === 'documents' ? `documents of ${contractId}` : `${fileId} ${versionTag}`

  async function toLookAt(list: Listed): Promise<Sent[]> {
    const own = list.contracts.filter((one) => !isFromSomebodyElse(one, identity) && !one.unreadable && !one.isLocked && othersOn(one, identity).length)
    const all = [...own.map((one) => contractSent(one, identity)), ...answersSent(list, identity)].filter((file) => !arrived.has(nameOf(file)))
    const without = own.filter(({ uniqueId: contractId, fileId }) => !arrived.has(nameOf({ is: 'documents', contractId, fileId })))
    const found = await documentsOf(clientFor(identity), without)
    const documents = without.flatMap((contract, i): Sent[] => {
      const { fileId, versionTag } = found[i] ?? {}
      return fileId ? [{ ...contractSent(contract, identity), is: 'documents', fileId, versionTag, notification: () => undefined }] : []
    })
    return [...documents, ...all]
  }

  // sent: what was sent again since the list was read, which is once to each. Gives whether anything was sent now
  async function look(list: Listed, sent: Set<string>): Promise<{ undelivered: Map<string, Undelivered>; isSent: boolean }> {
    const client = clientFor(identity)
    const files = await toLookAt(list)
    const open = (
      await aFewAtATime(files, async (file) => {
        const arrivals = await arrivalsOf(client, file.fileId)
        if (!arrivals) return []
        const missing = file.to(arrivals).filter((who) => {
          const { version } = arrivals.get(who) ?? {}
          return !version || (file.versionTag !== undefined && version !== file.versionTag)
        })
        if (!missing.length) arrived.add(nameOf(file))
        return missing.map((who) => ({ file, who, arrival: arrivals.get(who), name: `${file.fileId} ${who}` }))
      })
    ).flat()

    const again = open.filter(({ arrival, name }) => !arrival?.isOnItsWay && !arrival?.isDeleted && !sent.has(name))
    const people = [...new Set(again.map((one) => one.who))]
    const asked = new Map(await aFewAtATime(people, async (who) => [who, await askSigner(client, who)] as const))
    const queued = new Set<string>()
    for (const file of new Set(again.map((one) => one.file))) {
      const ready = again.filter((one) => one.file === file && asked.get(one.who)!.is === 'ready')
      const notificationOf = ({ who, arrival }: (typeof ready)[number]) => file.notification(who, arrival)
      for (const notification of new Set(ready.map(notificationOf))) {
        const those = ready.filter((one) => notificationOf(one) === notification)
        those.forEach(({ name }) => sent.add(name))
        const sendTo = sendToOf(those.map(({ who }) => ({ odinId: who, answer: asked.get(who) })))
        const queuedFor = await inTurn(() => sendAgain(client, file, sendTo, notification)).catch((e) => void console.error(`The file ${file.fileId} was not sent again:`, e))
        those.filter(({ who }) => queuedFor?.includes(who)).forEach(({ name }) => queued.add(name))
      }
    }

    const undelivered = new Map<string, Undelivered>()
    for (const { file: { of, answer }, who, arrival, name } of open) {
      const is = asked.get(who)?.is
      const why =
        arrival?.isOnItsWay || queued.has(name) ? undefined
        : arrival?.isDeleted ? 'they deleted it'
        : !is ? 'it was refused, and it is tried again later'
        : is === 'ready' ? 'it could not be sent now, and it is tried again later'
        : cannotBeSentTo[is]
      const { to } = undelivered.get(of) ?? undelivered.set(of, { answer, to: {} }).get(of)!
      to[who] ??= why
    }
    return { undelivered, isSent: queued.size > 0 }
  }

  return async (list) => {
    const mine = ++latest
    const isOver = () => mine !== latest
    const sent = new Set<string>()
    // Once more a few seconds after something was sent, by then or here. After that the next reading does it
    for (let isAgain = false; ; isAgain = true) {
      const seen = await oneAtATime(async () => (isOver() ? undefined : look(list, sent)))
      if (!seen || isOver()) return
      show(seen.undelivered)
      const isOnItsWay = [...seen.undelivered.values()].some(({ to }) => Object.values(to).includes(undefined))
      if (!isOnItsWay || (isAgain && !seen.isSent)) return
      await new Promise((resolve) => setTimeout(resolve, aFewSeconds))
      if (isOver()) return
    }
  }
}

const inWords: Record<Answer['answer'], string> = { signed: 'Your signature', withdrawn: 'Your withdrawal', declined: 'Your answer', rejected: 'Your answer' }

// A line for those who are still to get it, and one for each reason that it did not reach somebody
export function undeliveredInWords({ answer, to }: Undelivered): { line: string; isStuck: boolean }[] {
  const what = answer && inWords[answer]
  return [...new Set(Object.values(to))].map((why) => {
    const whom = Object.keys(to).filter((who) => to[who] === why).join(', ')
    if (why === undefined) return { line: `${what ? `${what} is on its way` : 'On its way'} to ${whom}`, isStuck: false }
    return { line: `${what ? `${what} was not delivered` : 'Not delivered'} to ${whom}: ${why}`, isStuck: true }
  })
}
