import { createExportedEccPair } from '@homebase-id/js-lib/auth'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createEnvelope, signEnvelope } from '../envelope'
import { changeContract, readList } from '../files/drive'
import type { KeptUpload } from '../files/fakeIdentity'
import { noteSealed } from '../files/sealedTo'
import { answersIn, contractsIn, documentsIn, identity, listAnswers, merry, sam } from '../files/testSupport'
import { declineContract, withdrawSignature } from './answerContract'
import { contractChecks } from './checkContracts'
import { deliveries, deliveryInWords, type Deliveries } from './delivery'
import { cancelContract, remindSigners } from './organizeContract'
import { standingOf } from './standing'
import { aContract, closeAt, deliver, isUpload, openedAt, sendFrom, sign, takeInAt, type Side } from './testSupport'

type Made = Awaited<ReturnType<typeof aContract>>
const three = [identity, sam, merry]
const [asks, waits, answers] = ['frodo.dotyou.cloud asks for your signature', 'frodo.dotyou.cloud still waits for your signature', 'sam.dotyou.cloud answered your request for a signature']
const notNow = 'it is tried again later'

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.useFakeTimers({ toFake: ['setTimeout', 'Date'], now: Date.parse('2026-12-29T12:00:00Z') })
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

// The page of somebody, as far as this goes: a reading of the list, and what is looked at a few seconds later. Each gives the lines
function pageOf(at: Side) {
  let seen: Deliveries = new Map()
  let shown = () => {}
  let times = 0
  const { look, stop } = deliveries(at.name, (now) => {
    seen = now
    times++
    shown()
  })
  const lines = () => [...seen.values()].flat().flatMap(deliveryInWords).map((one) => one.line)
  const untilShown = async (work: () => Promise<unknown>) => {
    at.here()
    const next = new Promise<void>((resolve) => (shown = resolve))
    await Promise.race([next, work()])
    return lines()
  }
  const read = () => untilShown(async () => look(await readList(at.client)))
  const soon = (ms = 5000) => untilShown(async () => {
    await vi.advanceTimersByTimeAsync(ms)
    await new Promise(() => {})
  })
  return { read, soon, look, stop, lines, seen: () => seen, isShown: () => times > 0 }
}

// The server of one still has the key that a drive of the other had before
const holdsAnOldKeyOf = async (at: Side, other: string) => {
  const connection = at.connections.find((one) => one.odinId === other)!
  connection.drive = { ...connection.drive!, publicKeyJwk: (await createExportedEccPair()).publicKeyJwk }
}
// It never landed: the recipient refused it for its key, which another one took the place of since
const refused = (at: Side, file: KeptUpload, who: string, key?: string) => {
  at.here()
  noteSealed(file.fileId, file.versionTag, { [who]: key ?? 'an old key' })
  file.outbox.delete(who)
  file.history.set(who, { latestTransferStatus: 'recipientIdentityReturnedSealedToUnknownKey', isInOutbox: false, latestSuccessfullyDeliveredVersionTag: null })
}
const again = ({ sentAgain }: Side) => sentAgain.map(({ fileType, recipients, notification }) => [fileType, recipients.join(), notification])
const inThe = async (at: Side) => (await openedAt(at)).contract
const askedAbout = ({ asked }: Side) => asked.filter((one) => /transfer-history|public-key|\/send$/.test(one))

describe('a contract for somebody who installed the app anew', () => {
  // Sam's drive is another one than Frodo's server knows
  const sentToAnOldKey = async () => {
    const made = await aContract(three)
    await made.sams.installAnew()
    await sendFrom(made.frodo, made.asked, { title: 'The second', signers: three })
    return made
  }

  it('is refused there, and sent again to the new drive by itself, the documents first; nothing is made anew, and he is notified', async () => {
    const made = await sentToAnOldKey()
    const { frodo, sams } = made
    expect([contractsIn(sams).length, documentsIn(sams).length], 'what was said to be sent').toEqual([0, 0])
    const page = pageOf(frodo)

    expect(await page.read()).toEqual([`On its way to ${sam}`])

    expect(again(frodo)).toEqual([[4103, sam, undefined], [4101, sam, asks]])
    for (const file of frodo.files) deliver(file, made.asked)
    expect(await page.soon()).toEqual([])
    const { contract, opened } = await openedAt(sams)
    expect(contract.title).toBe('The second')
    expect(standingOf(opened.known, sam)).toMatchObject({ is: 'waiting for you', may: { sign: true } })
    await sign(sams)
  })

  it('and is still in the outbox at the first look is on its way, looked at a few seconds later, sent again then, and looked at once more', async () => {
    const made = await aContract()
    await holdsAnOldKeyOf(made.frodo, sam)
    await cancelContract(identity, await inThe(made.frodo), '')
    const [file] = contractsIn(made.frodo)
    const page = pageOf(made.frodo)
    expect(await page.read()).toEqual([`On its way to ${sam}`])
    expect(again(made.frodo)).toEqual([])

    deliver(file, made.asked) // and his server refuses it
    expect(await page.soon()).toEqual([`On its way to ${sam}`])
    expect(again(made.frodo)).toHaveLength(1)
    deliver(file, made.asked)

    expect(await page.soon()).toEqual([])
    expect((await inThe(made.sams)).cancelled).toBeDefined()
    expect(vi.getTimerCount()).toBe(0)
  })
})

describe('of the two files of a contract', () => {
  it.each<[string, (made: Made) => KeptUpload, [number, string, string | undefined]]>([
    ['the contract, when only the documents arrived', ({ frodo }) => contractsIn(frodo)[0], [4101, sam, asks]],
    ['the documents, when only the contract arrived', ({ frodo }) => documentsIn(frodo)[0], [4103, sam, undefined]],
  ])('is sent again %s', async (_, which, sent) => {
    const made = await aContract(three)
    refused(made.frodo, which(made), sam)

    expect(await pageOf(made.frodo).read()).toEqual([`On its way to ${sam}`])

    expect(again(made.frodo)).toEqual([sent])
  })
})

describe('an answer for an organizer whose drive has another key', () => {
  const what = { signed: 'Your signature', declined: 'Your answer', withdrawn: 'Your withdrawal' }

  it.each<[keyof typeof what, (at: Side) => Promise<unknown>]>([
    ['signed', sign],
    ['declined', async (at) => declineContract(sam, await inThe(at), 'No.')],
    [
      'withdrawn',
      async (at) => {
        await sign(at)
        await withdrawSignature(sam, await inThe(at), '', at.signer)
      },
    ],
  ])('is sent again until it arrives, and then taken in: %s', async (answer, give) => {
    const made = await aContract()
    const { frodo, sams } = made
    await holdsAnOldKeyOf(sams, identity)
    await give(sams)
    const page = pageOf(sams)
    const last = answersIn(sams).at(-1)!
    expect(await page.read()).toEqual([`${what[answer]} is on its way to ${identity}`])
    deliver(last, { [identity]: frodo })
    expect(answersIn(frodo)).toEqual([])

    expect(await page.soon()).toEqual([`${what[answer]} is on its way to ${identity}`])

    expect(again(sams), 'of two answers the last one').toEqual([[4102, identity, answers]])
    deliver(last, { [identity]: frodo })
    expect(await page.soon()).toEqual([])
    frodo.here()
    expect(await listAnswers(frodo.client)).toMatchObject([{ from: sam, answer }])
    await takeInAt(frodo)
    expect((await inThe(frodo)).signed).toEqual(answer === 'signed' ? [identity, sam] : [identity])
  })

  it('is sent again with the withdrawal before it, without which it would be a second signature', async () => {
    const made = await aContract()
    const { frodo, sams } = made
    await sign(sams)
    deliver(answersIn(sams)[0], { [identity]: frodo })
    await takeInAt(frodo)
    await holdsAnOldKeyOf(sams, identity)
    vi.advanceTimersByTime(60_000)
    await withdrawSignature(sam, await inThe(sams), '', sams.signer)
    deliver(answersIn(sams)[1], { [identity]: frodo }) // which is refused, and what comes after it is not
    vi.advanceTimersByTime(60_000)
    await sign(sams)
    deliver(answersIn(sams)[2], { [identity]: frodo })

    expect(await pageOf(sams).read()).toEqual([`Your withdrawal is on its way to ${identity}`])
    deliver(answersIn(sams)[1], { [identity]: frodo })
    const [came] = [...(await takeInAt(frodo)).values()]

    expect(came).toEqual({ unusable: [], isChanged: true })
    expect((await inThe(frodo)).signed).toEqual([identity, sam])
    expect(answersIn(frodo)).toEqual([])
  })

  it.each([true, false])('is sent also when it says that the contract was rejected, without a notification; there was an old key: %s, or none to be had', async (isOld) => {
    const made = await aContract()
    const { frodo, sams } = made
    const { contract, opened } = await openedAt(frodo)
    const { Contents: contents, Signers: signers, AdditionalInfo: info } = opened.envelope!.Envelope
    const hidden = await signEnvelope(createEnvelope({ type: 'contract', contents, signers, additionalInfo: { ...info, more: 'And the boat.' } }), frodo.signer)
    await changeContract(frodo.client, contract, { envelope: hidden }, { recipients: [sam], sendTo: { [sam]: sams.drive.publicKeyJwk } })
    deliver(contractsIn(frodo)[0], made.asked)
    const { drive } = sams.connections[0]
    if (isOld) await holdsAnOldKeyOf(sams, identity)
    else delete sams.connections[0].drive
    sams.here()
    await contractChecks(sam, { checked: () => {}, rejected: () => {}, notRejected: () => expect.unreachable() }).checkAll(await readList(sams.client))
    deliver(answersIn(sams)[0], { [identity]: frodo })
    expect([contractsIn(sams).length, answersIn(frodo).length]).toEqual([0, 0])
    if (!isOld) sams.connections[0].drive = drive

    expect(await pageOf(sams).read()).toEqual([`Your answer is on its way to ${identity}`])

    expect(again(sams)).toEqual([[4102, identity, undefined]])
    deliver(answersIn(sams)[0], { [identity]: frodo })
    frodo.here()
    expect(await listAnswers(frodo.client)).toMatchObject([{ answer: 'rejected', rejected: { reason: 'not shown' } }])
  })

  // Merry knows the id, as she is on it too
  it('never goes to somebody else who sends a contract of the same id', async () => {
    const made = await aContract(three)
    await declineContract(sam, await inThe(made.sams), 'Frodo, your boat leaks.')
    deliver(answersIn(made.sams)[0], { [identity]: made.frodo })
    made.sams.receive({ ...contractsIn(made.frodo)[0], from: merry })

    expect(await pageOf(made.sams).read()).toEqual([])

    expect(again(made.sams)).toEqual([])
  })
})

describe('a change of a contract', () => {
  it('that closes it reaches a signer whose server refused it, and it is in effect for them', async () => {
    const made = await aContract()
    const { frodo, sams, asked } = made
    await sign(sams)
    deliver(answersIn(sams)[0], { [identity]: frodo })
    await takeInAt(frodo)
    deliver(contractsIn(frodo)[0], asked)
    await holdsAnOldKeyOf(frodo, sam)
    await closeAt(frodo)
    deliver(contractsIn(frodo)[0], asked)
    const isAtSam = async () => standingOf((await openedAt(sams)).opened.known, sam, await listAnswers(sams.client)).is
    expect(await isAtSam()).toBe('waiting for others')

    expect(await pageOf(frodo).read()).toEqual([`On its way to ${sam}`])
    deliver(contractsIn(frodo)[0], asked)

    expect(again(frodo), 'nobody was notified of it').toEqual([[4101, sam, undefined]])
    expect(await isAtSam()).toBe('in effect')
  })

  it.each<[string, (at: Side) => Promise<unknown>, string | undefined]>([
    ['that cancels it', async (at) => cancelContract(identity, await inThe(at), 'We moved.'), undefined],
    ['that reminds him', async (at) => remindSigners(identity, await inThe(at)), waits],
  ])('%s is sent again with the notification it had', async (_, change, notification) => {
    const made = await aContract()
    await holdsAnOldKeyOf(made.frodo, sam)
    await change(made.frodo)
    deliver(contractsIn(made.frodo)[0], made.asked)

    await pageOf(made.frodo).read()

    expect(again(made.frodo)).toEqual([[4101, sam, notification]])
  })

  it('that was a reminder to others goes to who signed too, who is not notified: everybody has the same contract', async () => {
    const made = await aContract(three)
    await sign(made.sams)
    deliver(answersIn(made.sams)[0], { [identity]: made.frodo })
    await takeInAt(made.frodo)
    deliver(contractsIn(made.frodo)[0], made.asked)
    await remindSigners(identity, await inThe(made.frodo))
    deliver(contractsIn(made.frodo)[0], made.asked)

    await pageOf(made.frodo).read()

    expect(again(made.frodo)).toEqual([[4101, sam, undefined]])
  })

  it('that was given up for one that came after it, which was not for him, arrives with that', async () => {
    const made = await aContract(three)
    const { frodo, asked } = made
    await sign(made.sams)
    deliver(answersIn(made.sams)[0], { [identity]: frodo })
    await takeInAt(frodo) // which waits for Sam and Merry when she is reminded
    await remindSigners(identity, await inThe(frodo))
    deliver(contractsIn(frodo)[0], asked)
    expect((await inThe(made.sams)).signed).toEqual([identity])

    await pageOf(frodo).read()
    deliver(contractsIn(frodo)[0], asked)

    expect((await inThe(made.sams)).signed).toEqual([identity, sam])
  })

  it('in the meantime is not passed over: what is another version by then is left to the next reading', async () => {
    const made = await aContract()
    const { frodo } = made
    refused(frodo, contractsIn(frodo)[0], sam)
    const list = await readList(frodo.client)
    await changeContract(frodo.client, list.contracts[0], { reminded: '2026-12-29T12:00:00Z' }, { recipients: [], sendTo: {} })

    const page = pageOf(frodo)
    page.look(list)
    await vi.waitFor(() => expect(page.lines()).toHaveLength(1), { timeout: 2000 })

    expect(again(frodo)).toEqual([])
    vi.setSystemTime(Date.now() + 60_000)
    await page.read()
    expect(again(frodo)).toEqual([[4101, sam, asks]])
  })
})

describe('who cannot be sent to', () => {
  it.each<[string, string, (at: Side) => void, (at: Side) => Promise<unknown> | void]>([
    ['does not have the app any more', 'they do not have the app any more', (at) => at.uninstall(), (at) => at.installAnew()],
    ['took the organizer out of the circle', 'they do not let you send it to them any more', (at) => at.letWrite(false), (at) => at.letWrite(true)],
  ])('is said to be, and why, and nothing is sent until they can: who %s', async (_, why, go, comeBack) => {
    const made = await aContract(three)
    const { frodo, sams, asked } = made
    go(sams)
    await cancelContract(identity, await inThe(frodo), '')
    deliver(contractsIn(frodo)[0], asked)
    const page = pageOf(frodo)

    for (let reading = 0; reading < 2; reading++) expect(await page.read()).toEqual([`Not delivered to ${sam}: ${why}`])
    expect(vi.getTimerCount(), 'it is not looked at again before the next reading').toBe(0)

    expect(again(frodo)).toEqual([])
    await comeBack(sams)
    vi.setSystemTime(Date.now() + 60_000)
    frodo.connections[0].drive = sams.published()
    expect(await page.read()).toEqual([`On its way to ${sam}`])
    deliver(contractsIn(frodo)[0], asked)
    expect(await page.read()).toEqual([])
  })

  it('is said when they cannot be reached now, and is tried again with each reading', async () => {
    const made = await aContract()
    refused(made.frodo, contractsIn(made.frodo)[0], sam)
    made.frodo.connections[0].refusal = { status: 502, title: 'Bad gateway' }
    const page = pageOf(made.frodo)

    expect(await page.read()).toEqual([`Not delivered to ${sam}: they cannot be reached now, and ${notNow}`])

    delete made.frodo.connections[0].refusal
    expect(await page.read()).toEqual([`On its way to ${sam}`])
  })

  it('refuses it again and again: it is sent after a minute, ten, an hour, and then once a day, also from a page that is loaded anew; that is said', async () => {
    const made = await aContract()
    const { frodo, sams } = made
    const [file] = contractsIn(frodo)
    const key = sams.drive.publicKeyJwk
    const minute = 60_000
    refused(frodo, file, sam)
    for (const [i, wait] of [0, 1, 10, 60, 1440, 1440].entries()) {
      if (wait) {
        vi.setSystemTime(Date.now() + wait * minute - 1000)
        expect(await pageOf(frodo).read(), `before ${wait}`).toEqual([`Not delivered to ${sam}: it did not arrive, and ${notNow}`])
        expect(again(frodo)).toHaveLength(i)
        vi.setSystemTime(Date.now() + 1000)
      }
      const page = pageOf(frodo)
      expect(await page.read(), `after ${wait}`).toEqual([`On its way to ${sam}`])
      expect(again(frodo)).toHaveLength(i + 1)
      page.stop()
      file.outbox.delete(sam)
      file.history.set(sam, { latestTransferStatus: 'recipientIdentityReturnedBadRequest', isInOutbox: false, latestSuccessfullyDeliveredVersionTag: null })
    }
    // With another key at once
    await sams.installAnew()
    expect(sams.published()!.publicKeyJwk).not.toBe(key)
    frodo.connections[0].drive = sams.published()
    expect(await pageOf(frodo).read()).toEqual([`On its way to ${sam}`])
  })

  it('is not sent the documents of a contract that is cancelled, and nothing is said or asked of them', async () => {
    const made = await aContract()
    const { frodo } = made
    refused(frodo, documentsIn(frodo)[0], sam)
    await cancelContract(identity, await inThe(frodo), '')
    deliver(contractsIn(frodo)[0], made.asked)
    frodo.asked.length = 0

    expect(await pageOf(frodo).read()).toEqual([])

    expect(again(frodo)).toEqual([])
    expect(askedAbout(frodo)).toHaveLength(1)
  })

  it('has deleted it, is said to have, and is not sent it again', async () => {
    const made = await aContract()
    await cancelContract(identity, await inThe(made.frodo), '')
    const { outbox, history } = contractsIn(made.frodo)[0]
    outbox.clear()
    history.set(sam, { ...history.get(sam)!, isInOutbox: false, latestTransferStatus: 'recipientIdentityReturnedFileDeleted' })

    expect(await pageOf(made.frodo).read()).toEqual([`Not delivered to ${sam}: they deleted it`])

    expect(again(made.frodo)).toEqual([])
  })

  it('is said when the sending itself fails', async () => {
    const made = await aContract()
    refused(made.frodo, contractsIn(made.frodo)[0], sam)
    const page = pageOf(made.frodo)
    const { fetch } = made.frodo
    made.frodo.here()
    const list = await readList(made.frodo.client)
    vi.stubGlobal('fetch', (...given: Parameters<typeof fetch>) => {
      const request = new Request(...given)
      return request.url.endsWith('/send') ? Promise.reject(new TypeError('fetch failed')) : fetch(request)
    })

    await page.look(list)

    expect(page.lines()).toEqual([`Not delivered to ${sam}: it could not be sent now, and ${notNow}`])
  })
})

describe('what is looked at again', () => {
  const askedNow = (at: Side) => at.asked.filter((one) => one.endsWith('/transfer-history')).length

  it('is what is on its way, less and less often, while the page is open, and not after it', async () => {
    const made = await aContract()
    const { frodo } = made
    await cancelContract(identity, await inThe(frodo), '')
    const page = pageOf(frodo)
    const onItsWay = [`On its way to ${sam}`]
    expect(await page.read()).toEqual(onItsWay)
    for (const seconds of [5, 15, 45, 120, 120, 120]) {
      frodo.asked.length = 0
      await vi.advanceTimersByTimeAsync(seconds * 1000 - 1)
      expect(askedNow(frodo), `before ${seconds}`).toBe(0)
      expect(await page.soon(1)).toEqual(onItsWay)
      expect(askedNow(frodo), `after ${seconds}`).toBe(1)
    }
    page.stop()
    frodo.asked.length = 0
    await vi.advanceTimersByTimeAsync(600_000)
    expect(askedNow(frodo)).toBe(0)
  })

  it('is no answer when its history cannot be read: what was known stays, and nothing that is not known is said to have arrived', async () => {
    const made = await aContract()
    const { frodo } = made
    await cancelContract(identity, await inThe(frodo), '')
    const page = pageOf(frodo)
    const failing = () =>
      vi.stubGlobal('fetch', (...given: Parameters<typeof frodo.fetch>) => {
        const request = new Request(...given)
        return request.url.includes('transfer-history') ? Promise.resolve(Response.json({ title: 'Down', status: 503 }, { status: 503 })) : frodo.fetch(request)
      })
    frodo.here()
    const list = await readList(frodo.client)
    failing()
    page.look(list)
    await vi.waitFor(() => expect(page.isShown()).toBe(true))
    expect([...page.seen()], 'nothing is known').toEqual([])

    expect(await page.read()).toEqual([`On its way to ${sam}`])
    failing()
    const next = page.look(list)
    await vi.waitFor(() => expect(vi.getTimerCount()).toBeGreaterThan(0))
    expect(page.lines()).toEqual([`On its way to ${sam}`])
    page.stop()
    void next
  })
})

describe('what is asked', () => {
  it('is nothing of what has arrived, once that is known, until the contract is another version', async () => {
    const made = await aContract(three)
    const { frodo, sams, asked } = made
    await sign(sams)
    deliver(answersIn(sams)[0], { [identity]: frodo })
    const [frodos, his] = [pageOf(frodo), pageOf(sams)]
    for (const [at, page, files] of [[frodo, frodos, 2], [sams, his, 1]] as const) {
      at.asked.length = 0
      expect(await page.read(), at.name).toEqual([])
      expect(askedAbout(at), at.name).toHaveLength(files)
      at.asked.length = 0
      expect(await page.read(), at.name).toEqual([])
      expect(at.asked.filter((one) => !one.includes('/payload/')), `${at.name}: the list alone`).toEqual([expect.stringContaining('/query-batch')])
    }

    await takeInAt(frodo)
    deliver(contractsIn(frodo)[0], asked)
    frodo.asked.length = 0
    expect(await frodos.read()).toEqual([])
    expect(askedAbout(frodo), 'the contract, and not the documents').toEqual([expect.stringContaining(`${contractsIn(frodo)[0].fileId}/transfer-history`)])
  })

  it('goes out once when two readings look at once', async () => {
    const made = await aContract(three)
    for (const file of made.frodo.files) refused(made.frodo, file, sam)
    const page = pageOf(made.frodo)
    made.frodo.here()
    const list = await readList(made.frodo.client)

    page.look(list)
    page.look(list)
    await vi.waitFor(() => expect(page.lines()).toEqual([`On its way to ${sam}`]), { timeout: 2000 })

    expect(again(made.frodo)).toEqual([[4103, sam, undefined], [4101, sam, asks]])
  })

  it('is no more than a few things at a time, with many contracts and people', async () => {
    const pippin = 'pippin.dotyou.cloud'
    const four = [...three, pippin]
    const made = await aContract(four)
    const { frodo, asked } = made
    for (let i = 0; i < 5; i++) await sendFrom(frodo, asked, { title: `No. ${i}`, signers: four })
    for (const file of frodo.files) for (const who of four.slice(1)) refused(frodo, file, who)
    const page = pageOf(frodo)
    frodo.here()
    const list = await readList(frodo.client)
    let [now, most] = [0, 0]
    vi.stubGlobal('fetch', async (...given: Parameters<typeof frodo.fetch>) => {
      most = Math.max(most, ++now)
      const answer = await frodo.fetch(...given)
      now--
      return answer
    })
    frodo.asked.length = 0

    page.look(list)
    await vi.waitFor(() => expect(page.lines()).toHaveLength(6), { timeout: 5000 })

    expect(most).toBe(4)
    expect(frodo.asked.filter((one) => one.endsWith('/public-key')), 'each person once').toHaveLength(3)
    expect(again(frodo).every(([, who]) => who === [sam, merry, pippin].join())).toBe(true)
    expect(frodo.asked.some(isUpload)).toBe(false)
  })

  it('is nothing of a contract that nobody else is on', async () => {
    const { frodo } = await aContract()
    await sendFrom(frodo, {}, { title: 'A note to self', signers: [identity] })
    frodo.asked.length = 0

    expect(await pageOf(frodo).read()).toEqual([])

    expect(askedAbout(frodo), 'only of the other').toHaveLength(2)
  })
})

describe('the lines', () => {
  it('name who is still to get it together, and each reason with whom it is for', () => {
    const gone = 'they do not have the app any more'
    expect(deliveryInWords({ to: { [sam]: undefined, [merry]: gone, 'pippin.dotyou.cloud': undefined } })).toEqual([
      { line: `On its way to ${sam}, pippin.dotyou.cloud`, isStuck: false },
      { line: `Not delivered to ${merry}: ${gone}`, isStuck: true },
    ])
    expect(deliveryInWords({ answer: 'signed', to: { [identity]: gone } })).toEqual([{ line: `Your signature was not delivered to ${identity}: ${gone}`, isStuck: true }])
  })
})
