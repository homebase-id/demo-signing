import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { checkIntact } from '../envelope'
import { contractReader, listAnswers, listContracts } from '../files/drive'
import { ContractChanged, failureInWords, NotCancelled, NotSent } from '../files/refusal'
import { answersIn, contractsIn, identity, sam } from '../files/testSupport'
import { declineContract } from './answerContract'
import { cancelContract, remindSigners, sendInPlaceOf, sentToAnyone } from './organizeContract'
import { standingOf } from './standing'
import { aContract, deliver, openedAt, sendFrom, sign, takeInAt, type Side } from './testSupport'

const merry = 'merry.dotyou.cloud'
const three = [identity, sam, merry]

const contractAt = async (at: Side) => (await openedAt(at)).contract
// Sam signs, and Frodo's app takes it in
async function signedBySam({ frodo, asked }: Awaited<ReturnType<typeof aContract>>) {
  await sign(asked[sam])
  frodo.receive(answersIn(asked[sam]).at(-1)!)
  await takeInAt(frodo)
  deliver(contractsIn(frodo)[0], asked)
}

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('cancelling', () => {
  it('reaches everybody on the contract, with its time and message, and takes back no signature', async () => {
    const made = await aContract(three)
    await signedBySam(made)
    const { frodo, asked } = made
    const contract = await contractAt(frodo)

    expect(await cancelContract(identity, contract, ' We moved.\n')).toEqual([])

    expect(contractsIn(frodo)[0].transitOptions?.recipients).toEqual([sam, merry])
    deliver(contractsIn(frodo)[0], asked)
    for (const at of [frodo, asked[sam], asked[merry]]) {
      const { contract: now, opened } = await openedAt(at)
      expect(now.cancelled, at.name).toEqual({ time: expect.stringMatching(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/), message: 'We moved.' })
      expect(now.signed, at.name).toEqual([identity, sam])
      expect(await checkIntact(opened.envelope!), at.name).toEqual({ intact: true, complete: false })
      expect(standingOf(now, at.name), at.name).toMatchObject({ is: 'cancelled', may: { sign: false, cancel: false, remind: false } })
    }
  })

  it('stands when an answer arrives later: it is not taken in, and stays', async () => {
    const { frodo, sams } = await aContract()
    await sign(sams) // Sam does not have the cancel yet
    await cancelContract(identity, (frodo.here(), await contractAt(frodo)), '')
    frodo.receive(answersIn(sams)[0])
    const version = contractsIn(frodo)[0].versionTag

    expect((await takeInAt(frodo)).size).toBe(0)

    expect(contractsIn(frodo)[0].versionTag).toBe(version)
    expect((await contractAt(frodo)).signed).toEqual([identity])
    expect(await listAnswers(frodo.client)).toMatchObject([{ from: sam, answer: 'signed' }])
  })

  it('is refused when the contract changed since it was read: the signature that came stays, and nothing is cancelled', async () => {
    const made = await aContract(three)
    const read = await contractAt(made.frodo)
    await signedBySam(made)

    const refused = await cancelContract(identity, read, '').catch((e) => e)

    expect(refused).toBeInstanceOf(ContractChanged)
    const now = await contractAt(made.frodo)
    expect(now.cancelled).toBeUndefined()
    expect(now.signed).toEqual([identity, sam])
  })

  it('names those it is not sent to', async () => {
    const { frodo } = await aContract(three)
    delete frodo.connections[1].drive

    expect(await cancelContract(identity, await contractAt(frodo), '')).toEqual([merry])
    expect((await contractAt(frodo)).cancelled).toBeTruthy()
  })
})

describe('reminding', () => {
  it('goes to those who have not signed, also who declined, with a notification that says nothing of the contract', async () => {
    const pippin = 'pippin.dotyou.cloud'
    const made = await aContract([...three, pippin])
    await signedBySam(made)
    const { frodo, asked } = made
    await declineContract(merry, await contractAt(asked[merry]), '')
    frodo.receive(answersIn(asked[merry])[0])
    const samsCopy = contractsIn(asked[sam])[0].versionTag

    expect(await remindSigners(identity, await contractAt(frodo))).toEqual([])

    const { transitOptions, sentPayloads } = contractsIn(frodo)[0]
    expect(transitOptions).toMatchObject({
      recipients: [merry, pippin],
      useAppNotification: true,
      appNotificationOptions: { silent: false, unEncryptedMessage: 'frodo.dotyou.cloud still waits for your signature' },
    })
    expect(sentPayloads).toEqual([])
    deliver(contractsIn(frodo)[0], asked)
    expect(contractsIn(asked[sam])[0].versionTag, 'who signed is sent nothing').toBe(samsCopy)
    const { contract, opened } = await openedAt(asked[merry])
    expect(contract.reminded).toBeTruthy()
    expect(opened.notTrusted).toBeUndefined()
    expect(standingOf(contract, merry).may.sign).toBe(true)
  })

  it('says when that was last done, and leaves the rest of the contract as it was', async () => {
    const { frodo } = await aContract()
    const before = await contractAt(frodo)
    vi.useFakeTimers({ toFake: ['Date'], now: Date.parse('2026-12-29T12:00:00Z') })
    await remindSigners(identity, before)
    vi.setSystemTime(Date.parse('2026-12-30T08:00:00Z'))
    await remindSigners(identity, await contractAt(frodo))

    expect(await contractAt(frodo)).toEqual({ ...before, reminded: '2026-12-30T08:00:00Z', versionTag: contractsIn(frodo)[0].versionTag, header: expect.anything() })
  })

  it('never goes to the organizer, who may not have signed either', async () => {
    const { frodo } = await aContract([identity, sam], false)

    await remindSigners(identity, await contractAt(frodo))

    expect(contractsIn(frodo)[0].transitOptions?.recipients).toEqual([sam])
  })

  it('is not said to be done when none of them can be sent to', async () => {
    const { frodo } = await aContract()
    delete frodo.connections[0].drive

    const refused = await remindSigners(identity, await contractAt(frodo)).catch((e) => e)

    expect(refused).toBeInstanceOf(NotSent)
    expect(failureInWords('Not reminded', identity, refused)).toBe('Not reminded. Nobody can be sent to now of sam.dotyou.cloud.')
    expect((await contractAt(frodo)).reminded).toBeUndefined()
  })

  it('stays with the contract when a signature is taken in after it, and who was left out gets the whole of it then', async () => {
    const made = await aContract(three)
    const { frodo, asked } = made
    await remindSigners(identity, await contractAt(frodo))
    deliver(contractsIn(frodo)[0], asked)
    await signedBySam(made)

    for (const name of [sam, merry]) expect(await contractAt(asked[name]), name).toMatchObject({ signed: [identity, sam], reminded: expect.any(String) })
  })
})

describe('a contract in place of another', () => {
  async function replacing() {
    const made = await aContract(three)
    const old = await contractAt(made.frodo)
    const replaces = { id: old.uniqueId, title: old.title }
    const send = () => sendFrom(made.frodo, made.asked, { title: 'The second try', signers: three, replaces })
    const byTitle = async (at = made.frodo) => {
      at.here()
      return Object.fromEntries((await listContracts(at.client)).map((one) => [one.title, one]))
    }
    return { ...made, old, send, byTitle }
  }

  it('is sent first, and only then the old one is cancelled, with a message of its own; everybody has both', async () => {
    const { frodo, asked, old, send, byTitle } = await replacing()
    frodo.asked.length = 0

    const sent = await sendInPlaceOf(identity, old, 'A page was missing.', send)

    expect(sent).toMatchObject({ title: 'The second try', notSentTo: [], replaced: { title: old.title, notSentTo: [] } })
    expect(sent.replaced.failed).toBeUndefined()
    const writes = frodo.asked.filter((asked) => /\/files(\/[0-9a-f-]{36})?$/.test(asked)).map((asked) => asked.split(' ')[0])
    expect(writes, 'the documents and the contract, then the cancel').toEqual(['POST', 'POST', 'PATCH'])
    deliver(contractsIn(frodo)[0], asked)
    for (const at of [frodo, asked[sam], asked[merry]]) {
      const now = await byTitle(at)
      expect(now[old.title].cancelled?.message, at.name).toBe('A page was missing.')
      expect(now['The second try'], at.name).toMatchObject({ replaces: { id: old.uniqueId, title: old.title }, message: 'Please sign before Friday.' })
      expect(now['The second try'].cancelled, at.name).toBeUndefined()
      expect((await contractReader(at.client, now['The second try']).envelope()).length, at.name).toBeGreaterThan(0)
    }
  })

  it('that is not stored leaves the old one as it was', async () => {
    const { frodo, old } = await replacing()

    await expect(sendInPlaceOf(identity, old, '', () => Promise.reject(new Error('offline')))).rejects.toThrow('offline')

    expect(contractsIn(frodo).map((file) => file.versionTag)).toEqual([old.versionTag])
  })

  it('that is sent to nobody leaves the old one as it was, and that is said', async () => {
    const { frodo, old, send, byTitle } = await replacing()
    frodo.noLongerConnected.push(sam, merry)

    const sent = await sendInPlaceOf(identity, old, '', send)

    expect(sentToAnyone(sent)).toBe(false)
    expect(sent.replaced.failed).toBeInstanceOf(NotCancelled)
    expect((await byTitle())[old.title].cancelled).toBeUndefined()
  })

  it('stays when the cancel fails after it: both stand, and why is told', async () => {
    const { frodo, old, send } = await replacing()

    const sent = await sendInPlaceOf(identity, old, '', async () => {
      const done = await send()
      frodo.refuseWith(503, 'Down')
      return done
    })

    expect(sent.notSentTo).toEqual([])
    expect(failureInWords('Not cancelled', identity, sent.replaced.failed)).toBe('Not cancelled. frodo.dotyou.cloud refused: Down (503)')
    expect(contractsIn(frodo).length).toBe(2)
    expect(contractsIn(frodo)[0].versionTag).toBe(old.versionTag)
  })

  it('cancels the old one as it is by then: a signature that came in between stays in it', async () => {
    const made = await replacing()
    await signedBySam(made)
    made.frodo.here()

    const sent = await sendInPlaceOf(identity, made.old, '', made.send)

    expect(sent.replaced.failed).toBeUndefined()
    expect((await made.byTitle())[made.old.title]).toMatchObject({ signed: [identity, sam], cancelled: { message: '' } })
  })

  it('does not cancel an old one that everybody has signed in between', async () => {
    const made = await aContract()
    const old = await contractAt(made.frodo)
    await signedBySam(made)
    made.frodo.here()

    const { replaced } = await sendInPlaceOf(identity, old, '', () => sendFrom(made.frodo, made.asked))

    expect(failureInWords('Not cancelled', identity, replaced.failed)).toBe('Not cancelled. Everybody has signed it by now.')
    expect(contractsIn(made.frodo).length).toBe(2)
  })

  it('has nothing more to cancel when that was done elsewhere', async () => {
    const { old, send, byTitle } = await replacing()
    await cancelContract(identity, old, 'Elsewhere.')

    expect((await sendInPlaceOf(identity, old, 'Here.', send)).replaced).toEqual({ title: old.title, notSentTo: [] })
    expect((await byTitle())[old.title].cancelled?.message).toBe('Elsewhere.')
  })
})
