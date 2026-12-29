import { clientFor } from '../auth/auth'
import { askSigner, sendToOf, type SignerAnswer } from '../connections/signers'
import { lastAnswerOf, type Answer } from '../files/answerFile'
import type { Contract } from '../files/contractFile'
import { answered, arrivalsOf, asksToSign, documentsOf, sendAgain, stillWaits, type Arrival, type Listed, type SentFile } from '../files/drive'
import { forgetSealed, mayBeSentAgain } from '../files/sealedTo'
import { inTurn, turns } from './inTurn'
import { rejectionsOf } from './rejectContract'

// Sent means arrived. What the identity answers to an upload is only that the file waits to be sent. This looks what became of the files that this
// identity sent, says so, and sends again what did not arrive. It is the one place that knows

// What is known of a contract of the reader's own, or of one of their answers to somebody else's: who has not got it. Nobody when it has arrived
export interface Delivery {
  answer?: Answer['answer']
  to: NotThere
}
type NotThere = Record<string, string | undefined> // why it did not arrive, as the end of a sentence. Undefined while it is on its way
// By the file id of the contract, or of the answer that says that it was rejected. None for one of which nothing is known yet
export type Deliveries = ReadonlyMap<string, Delivery[]>

interface Sent extends SentFile {
  of: string // as above
  answer?: Answer['answer']
  to: (arrivals: Map<string, Arrival>) => string[]
  notification: (who: string, arrival?: Arrival) => string | undefined // as it had when it was sent
}

const few = 4
const second = 1000
const pauses = [5 * second, 15 * second, 45 * second, 120 * second]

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

// For one identity, while the page is loaded: what has arrived is not asked about again. look is called with each reading of the list, which there
// is after everything that sends something; it goes on looking while something is on its way, until it is called again or stopped
export function deliveries(identity: string, show: (deliveries: Deliveries) => void): { look: (list: Listed) => Promise<void>; stop: () => void } {
  const known = new Map<string, NotThere>() // by the name of the file
  const oneAtATime = turns() // two that look at once would each send it again
  let latest = 0

  // The documents of a contract and an answer have one version: only a changed contract is to arrive anew
  const nameOf = ({ is, contractId, fileId, versionTag }: Pick<Sent, 'is' | 'contractId' | 'fileId' | 'versionTag'>) =>
    is === 'documents' ? `documents of ${contractId}` : `${fileId} ${versionTag}`
  const hasArrived = (name: string) => Object.keys(known.get(name) ?? { nobody: 'yet' }).length === 0

  // Nobody signs one that is cancelled: its documents, which can be 500 MB, are for nothing then
  async function sentFiles(list: Listed): Promise<Sent[]> {
    const own = list.contracts.filter((one) => !isFromSomebodyElse(one, identity) && !one.unreadable && !one.isLocked && othersOn(one, identity).length)
    const without = own.filter(({ uniqueId: contractId, fileId, cancelled }) => !cancelled && !hasArrived(nameOf({ is: 'documents', contractId, fileId })))
    const found = await documentsOf(clientFor(identity), without)
    const documents = without.flatMap((contract, i): Sent[] => {
      const { fileId, versionTag } = found[i] ?? {}
      return fileId ? [{ ...contractSent(contract, identity), is: 'documents', fileId, versionTag, notification: () => undefined }] : []
    })
    return [...documents, ...own.map((one) => contractSent(one, identity)), ...answersSent(list, identity)]
  }

  // Gives whether anything was sent now
  async function lookAt(files: Sent[]): Promise<boolean> {
    const client = clientFor(identity)
    const looked = await aFewAtATime(
      files.filter((file) => !hasArrived(nameOf(file))),
      async (file) => ({ file, arrivals: await arrivalsOf(client, file.fileId) }),
    )
    // A history that can't be read now is no answer: what was known stays
    const open = looked.flatMap(({ file, arrivals }) => {
      if (!arrivals) return []
      const missing = file.to(arrivals).filter((who) => {
        const { version } = arrivals.get(who) ?? {}
        return !version || (file.versionTag !== undefined && version !== file.versionTag)
      })
      known.set(nameOf(file), {})
      if (!missing.length) forgetSealed(file.fileId)
      return missing.map((who) => ({ file, who, arrival: arrivals.get(who) }))
    })
    const tell = ({ file, who }: (typeof open)[number], why?: string) => void (known.get(nameOf(file))![who] = why)

    for (const one of open) tell(one, one.arrival?.isDeleted ? 'they deleted it' : undefined)
    const refused = open.filter(({ arrival }) => !arrival?.isOnItsWay && !arrival?.isDeleted)
    const people = [...new Set(refused.map((one) => one.who))]
    const asked = new Map(await aFewAtATime(people, async (who) => [who, await askSigner(client, who)] as const))
    const toSend = refused.filter((one) => {
      const { file, who } = one
      const answer = asked.get(who)!
      if (answer.is !== 'ready') tell(one, cannotBeSentTo[answer.is])
      else if (!mayBeSentAgain(file.fileId, file.versionTag, who, answer.publicKeyJwk)) tell(one, 'it did not arrive, and it is tried again later')
      else return true
      return false
    })

    let isSent = false
    const notificationOf = ({ file, who, arrival }: (typeof open)[number]) => file.notification(who, arrival)
    for (const file of new Set(toSend.map((one) => one.file))) {
      const ofIt = toSend.filter((one) => one.file === file)
      for (const notification of new Set(ofIt.map(notificationOf))) {
        const those = ofIt.filter((one) => notificationOf(one) === notification)
        const sendTo = sendToOf(those.map(({ who }) => ({ odinId: who, answer: asked.get(who) })))
        const queuedFor = await inTurn(() => sendAgain(client, file, sendTo, notification)).catch((e) => void console.error(`The file ${file.fileId} was not sent again:`, e))
        isSent ||= !!queuedFor?.length
        for (const one of those) if (!queuedFor?.includes(one.who)) tell(one, 'it could not be sent now, and it is tried again later')
      }
    }
    return isSent
  }

  // The documents of a contract and the contract are one for who reads it. What is known of nobody's is left out
  function whatIsKnown(files: Sent[]): Map<string, Delivery[]> {
    const all = new Map<string, Delivery[]>()
    for (const file of files) {
      const { of, answer, is } = file
      const to = known.get(nameOf(file))
      if (!to) continue
      const those = all.get(of) ?? all.set(of, []).get(of)!
      const together = is === 'answer' ? undefined : those[0]
      if (!together) those.push({ answer, to: { ...to } })
      else for (const [who, why] of Object.entries(to)) together.to[who] ??= why
    }
    return all
  }

  const stop = () => void latest++
  const look = async (list: Listed): Promise<void> => {
    const mine = ++latest
    const isOver = () => mine !== latest
    // Soon after something was sent, by then or here, and then less and less often
    for (let pause = 0; ; pause++) {
      const seen = await oneAtATime(async () => {
        if (isOver()) return undefined
        const files = await sentFiles(list)
        const isSent = await lookAt(files)
        return { all: whatIsKnown(files), isSent }
      })
      if (!seen || isOver()) return
      show(seen.all)
      if (![...seen.all.values()].flat().some(({ to }) => Object.values(to).includes(undefined))) return
      if (seen.isSent) pause = 0
      await new Promise((resolve) => setTimeout(resolve, pauses[pause] ?? pauses.at(-1)))
      if (isOver()) return
    }
  }
  return { look, stop }
}

const inWords: Record<Answer['answer'], string> = { signed: 'Your signature', withdrawn: 'Your withdrawal', declined: 'Your answer', rejected: 'Your answer' }

// A line for those who are still to get it, and one for each reason that it did not reach somebody. None when it has arrived
export function deliveryInWords({ answer, to }: Delivery): { line: string; isStuck: boolean }[] {
  const what = answer && inWords[answer]
  return [...new Set(Object.values(to))].map((why) => {
    const whom = Object.keys(to).filter((who) => to[who] === why).join(', ')
    if (why === undefined) return { line: `${what ? `${what} is on its way` : 'On its way'} to ${whom}`, isStuck: false }
    return { line: `${what ? `${what} was not delivered` : 'Not delivered'} to ${whom}: ${why}`, isStuck: true }
  })
}

// What became of one answer of the reader's, or without one of what they sent as the organizer, for the lines that say what happens with it next. Of an answer
// given a moment ago nothing is known yet, but that it is on its way
export function whatBecame(answer: Answer['answer'] | undefined, all: Delivery[] = [], sentTo?: string): { hasArrived: boolean; line?: string; isStuck?: boolean } {
  const delivery = all.find((one) => one.answer === answer) ?? (sentTo === undefined ? undefined : { answer, to: { [sentTo]: undefined } })
  const [first] = delivery ? deliveryInWords(delivery) : []
  return { hasArrived: !!delivery && !first, ...first }
}
