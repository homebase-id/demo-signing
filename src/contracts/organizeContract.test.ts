import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { checkIntact } from '../envelope'
import { contractReader } from '../files/drive'
import { failureInWords, NoDriveKey, NotDone } from '../files/refusal'
import { answersIn, contractsIn, identity, listAnswers, listContracts, merry, sam } from '../files/testSupport'
import { declineContract } from './answerContract'
import { cancelContract, readContracts, remindSigners, sendAgain, sentToAnyone, stillNotSentTo } from './organizeContract'
import { standingOf } from './standing'
import { aContract, deliver, openedAt, sendFrom, sign, takeInAt, type Side } from './testSupport'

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

    expect(await cancelContract(identity, contract, ' We moved.\n')).toEqual({ to: [sam, merry], notSentTo: [] })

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

  it('cancels the contract as it is by then: a signature that was taken in while the message was written stays in it', async () => {
    const made = await aContract(three)
    const read = await contractAt(made.frodo)
    await signedBySam(made)

    await cancelContract(identity, read, 'We moved.')

    expect(await contractAt(made.frodo)).toMatchObject({ signed: [identity, sam], cancelled: { message: 'We moved.' } })
  })

  it('is refused, and why is said, when everybody signed in between, or it was cancelled elsewhere', async () => {
    const made = await aContract()
    const read = await contractAt(made.frodo)
    await signedBySam(made)
    const other = await aContract()
    const readOther = await contractAt(other.frodo)
    await cancelContract(identity, readOther, 'Elsewhere.')
    const why = async (work: Promise<unknown>) => failureInWords('Not done', identity, await work.catch((e) => e))

    expect(await why(cancelContract(identity, readOther, 'Here.'))).toBe('Not done. It is cancelled already.')
    expect(await why(remindSigners(identity, readOther))).toBe('Not done. It is cancelled already.')
    expect((await contractAt(other.frodo)).cancelled?.message).toBe('Elsewhere.')
    made.frodo.here()
    expect(await why(cancelContract(identity, read, ''))).toBe('Not done. Everybody has signed it by now.')
    expect(await why(remindSigners(identity, read))).toBe('Not done. Everybody else has signed it by now.')
  })

  it('names those it is not sent to', async () => {
    const { frodo } = await aContract(three)
    delete frodo.connections[1].drive

    expect(await cancelContract(identity, await contractAt(frodo), '')).toEqual({ to: [sam, merry], notSentTo: [merry] })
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

    expect(await remindSigners(identity, await contractAt(frodo))).toEqual({ to: [merry, pippin], notSentTo: [] })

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

    expect(refused).toBeInstanceOf(NotDone)
    expect(failureInWords('Not reminded', identity, refused)).toBe('Not reminded. Nobody can be sent to now of sam.dotyou.cloud.')
    expect((await contractAt(frodo)).reminded).toBeUndefined()
  })

  it('goes by the contract as it is by then: who signed in between is not reminded', async () => {
    const made = await aContract(three)
    const read = await contractAt(made.frodo)
    await signedBySam(made)

    expect(await remindSigners(identity, read)).toEqual({ to: [merry], notSentTo: [] })
    expect((await contractAt(made.frodo)).signed).toEqual([identity, sam])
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

describe('sending it again', () => {
  it.each(['waits', 'is signed by everybody', 'is cancelled'])('gives the contract as it is to who missed the last change, when it %s, and notifies nobody', async (state) => {
    const made = await aContract(three)
    const { frodo, asked } = made
    await signedBySam(made)
    if (state === 'is signed by everybody') {
      await sign(asked[merry])
      frodo.receive(answersIn(asked[merry])[0])
      await takeInAt(frodo)
    }
    if (state === 'is cancelled') await cancelContract(identity, await contractAt(frodo), 'We moved.')
    const before = await contractAt(frodo) // and nothing of it reached Sam and Merry

    expect(await sendAgain(identity, before)).toEqual({ to: [sam, merry], notSentTo: [] })

    const { transitOptions, sentPayloads } = contractsIn(frodo)[0]
    expect(transitOptions?.useAppNotification).toBeFalsy()
    expect(sentPayloads).toEqual([])
    deliver(contractsIn(frodo)[0], asked)
    for (const name of [sam, merry]) {
      const { contract, opened } = await openedAt(asked[name])
      expect(contract, name).toMatchObject({ signed: before.signed, cancelled: before.cancelled })
      expect(opened.known.signed.toSorted(), name).toEqual(before.signed.toSorted())
    }
    expect(await contractAt(frodo)).toEqual({ ...before, versionTag: contractsIn(frodo)[0].versionTag, header: expect.anything() })
  })

  it('is not said to be done when nobody can be sent to', async () => {
    const { frodo } = await aContract()
    delete frodo.connections[0].drive

    await expect(sendAgain(identity, await contractAt(frodo))).rejects.toThrow('Nobody can be sent to now of sam.dotyou.cloud.')
  })
})

describe('who has not got the latest change', () => {
  it('is who it was not sent to, and who missed the one before and was not meant to get this one', () => {
    expect(stillNotSentTo([], { to: [sam, merry], notSentTo: [merry] })).toEqual([merry])
    expect(stillNotSentTo([sam, merry], { to: [merry], notSentTo: [] }), 'a reminder to Merry').toEqual([sam])
    expect(stillNotSentTo([sam, merry], { to: [merry], notSentTo: [merry] })).toEqual([sam, merry])
    expect(stillNotSentTo([sam, merry], { to: [sam, merry], notSentTo: [] }), 'what goes to all brings everything').toEqual([])
    expect(stillNotSentTo([sam], { to: [sam, merry], notSentTo: [merry], notKnown: true }), 'whom it was sent to is not known').toEqual([sam, merry])
  })
})

describe('reading the list', () => {
  const read = async (at: Side) => {
    const happened: string[] = []
    at.here()
    await readContracts(at.name, {
      begin: () => true,
      listed: ({ contracts, answers }) => happened.push(`${contracts[0].signed.length} signed, ${answers.length} answers`),
      takenIn: (came) => happened.push(`${came.size} taken in`),
    })
    return happened
  }

  it('gives it at once, takes the answers in, and gives it again when that changed a contract', async () => {
    const { frodo, sams } = await aContract()
    expect(await read(frodo)).toEqual(['1 signed, 0 answers', '0 taken in'])

    await sign(sams)
    frodo.receive(answersIn(sams)[0])

    expect(await read(frodo)).toEqual(['1 signed, 1 answers', '1 taken in', '2 signed, 0 answers'])
  })

  it('asks nothing when it is not wanted any more by the time it has the turn', async () => {
    const { frodo } = await aContract()
    frodo.here()
    frodo.asked.length = 0
    const never = () => expect.unreachable()

    await readContracts(identity, { begin: () => false, listed: never, takenIn: never })

    expect(frodo.asked).toEqual([])
  })
})

describe('a contract in place of another', () => {
  async function replacing(signers = three) {
    const made = await aContract(signers)
    const old = await contractAt(made.frodo)
    const replaces = { id: old.uniqueId, title: old.title }
    const send = (message = '') => sendFrom(made.frodo, made.asked, { title: 'The second try', signers, replaces }, true, { contract: old, message })
    const byTitle = async (at = made.frodo) => {
      at.here()
      return Object.fromEntries((await listContracts(at.client)).map((one) => [one.title, one]))
    }
    return { ...made, old, send, byTitle }
  }
  // The identity refuses what comes with this method from now on; the browser is Frodo's again before each sending
  const refusing = (frodo: Side, method: string) => {
    const here = frodo.here
    frodo.here = () => {
      here()
      vi.stubGlobal('fetch', (...asked: Parameters<typeof frodo.fetch>) => {
        const request = new Request(...asked)
        const isWrite = request.method === method && !request.url.endsWith('/query-batch')
        return isWrite ? Promise.resolve(Response.json({ title: 'Down' }, { status: 503 })) : frodo.fetch(request)
      })
    }
  }

  it('is sent first, and only then the old one is cancelled, with a message of its own; everybody has both', async () => {
    const { frodo, asked, old, send, byTitle } = await replacing()
    frodo.asked.length = 0

    const sent = await send('A page was missing.')

    expect(sent).toEqual({ title: 'The second try', to: [sam, merry], notSentTo: [], replaced: { title: old.title, notSentTo: [] } })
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
    const { frodo, old, send } = await replacing()
    refusing(frodo, 'POST')

    await expect(send()).rejects.toMatchObject({ response: { status: 503 } })

    expect(contractsIn(frodo).map((file) => file.versionTag)).toEqual([old.versionTag])
  })

  it('that is sent to nobody leaves the old one as it was, and that is said', async () => {
    const { frodo, old, send, byTitle } = await replacing()
    frodo.noLongerConnected.push(sam, merry)

    const sent = await send()

    expect(sentToAnyone(sent)).toBe(false)
    expect(failureInWords('Not cancelled', identity, sent.replaced?.failed)).toBe('Not cancelled. Nobody was sent the new one.')
    expect((await byTitle())[old.title].cancelled).toBeUndefined()
  })

  it('leaves the old one as it was when it is not known whether anybody was sent the new one', async () => {
    const { frodo, old, send, byTitle } = await replacing()
    let uploads = 0
    const here = frodo.here
    frodo.here = () => {
      here()
      vi.stubGlobal('fetch', async (...asked: Parameters<typeof frodo.fetch>) => {
        const request = new Request(...asked)
        const isSecond = request.method === 'POST' && request.url.endsWith('/files') && ++uploads === 2
        const answer = await frodo.fetch(request)
        if (isSecond) throw new TypeError('fetch failed')
        return answer
      })
    }

    const sent = await send()

    expect(sent).toMatchObject({ title: 'The second try', to: [sam, merry], notSentTo: [], notKnown: true })
    expect(failureInWords('Not cancelled', identity, sent.replaced?.failed)).toBe('Not cancelled. It is not known whether anybody was sent the new one.')
    expect((await byTitle())[old.title].cancelled).toBeUndefined()
  })

  it('stays when the cancel fails after it: both stand, and why is told', async () => {
    const { frodo, old, send } = await replacing()
    refusing(frodo, 'PATCH')

    const sent = await send()

    expect(sent.notSentTo).toEqual([])
    expect(failureInWords('Not cancelled', identity, sent.replaced?.failed)).toBe('Not cancelled. frodo.dotyou.cloud refused: Down (503)')
    expect(contractsIn(frodo).length).toBe(2)
    expect(contractsIn(frodo)[0].versionTag).toBe(old.versionTag)
  })

  it('cancels the old one as it is by then: a signature that came in between stays in it', async () => {
    const made = await replacing()
    await signedBySam(made)

    const sent = await made.send()

    expect(sent.replaced?.failed).toBeUndefined()
    expect((await made.byTitle())[made.old.title]).toMatchObject({ signed: [identity, sam], cancelled: { message: '' } })
  })

  it('does not cancel an old one that everybody has signed in between', async () => {
    const made = await replacing([identity, sam])
    await signedBySam(made)

    const { replaced } = await made.send()

    expect(failureInWords('Not cancelled', identity, replaced?.failed)).toBe('Not cancelled. Everybody has signed it by now.')
    expect(contractsIn(made.frodo).length).toBe(2)
  })

  it('has nothing more to cancel when that was done elsewhere', async () => {
    const { old, send, byTitle } = await replacing()
    await cancelContract(identity, old, 'Elsewhere.')

    expect((await send('Here.')).replaced).toEqual({ title: old.title, notSentTo: [] })
    expect((await byTitle())[old.title].cancelled?.message).toBe('Elsewhere.')
  })
})

describe('a new contract', () => {
  it('is not begun without the key of the drive: no file is read, and nothing is asked', async () => {
    const { frodo, asked } = await aContract()
    frodo.kept.delete('zk-drives')
    frodo.asked.length = 0
    const file = new File(['a'], 'a.txt')
    const read = vi.spyOn(file, 'slice')

    await expect(sendFrom(frodo, asked, { files: [file] })).rejects.toBeInstanceOf(NoDriveKey)

    expect(read).not.toHaveBeenCalled()
    expect(frodo.asked).toEqual([])
  })
})
