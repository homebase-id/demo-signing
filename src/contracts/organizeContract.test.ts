import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { checkIntact } from '../envelope'
import { contractReader } from '../files/drive'
import { failureInWords, NoDriveKey, NotDone, NotKnown } from '../files/refusal'
import { signerWithANewKey } from '../envelope/testSupport'
import { answersIn, contractsIn, documentsIn, identity, listAnswers, listContracts, merry, newContract, sam } from '../files/testSupport'
import { declineContract } from './answerContract'
import { cancelContract, lookUpSent, readContracts, remindSigners, sendAgain, sendContract, sentToAnyone, signOwnContract, stillNotSentTo } from './organizeContract'
import { standingOf } from './standing'
import { aContract, closeAt, deliver, droppingAt, isChange, isUpload, openedAt, sendFrom, sign, takeInAt, type Side } from './testSupport'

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

  it('is refused, and why is said, when it was closed in between, or cancelled elsewhere; not because everybody has signed', async () => {
    const made = await aContract()
    const read = await contractAt(made.frodo)
    await signedBySam(made)
    const signed = await aContract()
    await signedBySam(signed)
    expect(await cancelContract(identity, await contractAt(signed.frodo), '')).toMatchObject({ to: [sam] })
    await closeAt(made.frodo)
    const other = await aContract()
    const readOther = await contractAt(other.frodo)
    await cancelContract(identity, readOther, 'Elsewhere.')
    const why = async (work: Promise<unknown>) => failureInWords('Not done', identity, await work.catch((e) => e))

    expect(await why(cancelContract(identity, readOther, 'Here.'))).toBe('Not done. It is cancelled already.')
    expect(await why(remindSigners(identity, readOther))).toBe('Not done. It is cancelled already.')
    expect((await contractAt(other.frodo)).cancelled?.message).toBe('Elsewhere.')
    made.frodo.here()
    expect(await why(cancelContract(identity, read, ''))).toBe('Not done. It is closed already.')
    expect(await why(remindSigners(identity, read))).toBe('Not done. It is closed already.')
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

  it('is for nobody when everybody else has signed by now', async () => {
    const made = await aContract()
    const read = await contractAt(made.frodo)
    await signedBySam(made)
    made.frodo.here()

    await expect(remindSigners(identity, read)).rejects.toThrow('Everybody else has signed it by now.')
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
  it.each(['waits', 'is closed', 'is cancelled'])('gives the contract as it is to who missed the last change, when it %s, and notifies nobody', async (state) => {
    const made = await aContract(three)
    const { frodo, asked } = made
    await signedBySam(made)
    if (state === 'is closed') {
      await sign(asked[merry])
      frodo.receive(answersIn(asked[merry])[0])
      await takeInAt(frodo)
      await closeAt(frodo)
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

  it('does not cancel an old one that was closed in between', async () => {
    const made = await replacing([identity, sam])
    await signedBySam(made)
    await closeAt(made.frodo)

    const { replaced } = await made.send()

    expect(failureInWords('Not cancelled', identity, replaced?.failed)).toBe('Not cancelled. It is closed already.')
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

describe('something of which the answer is lost, when it cannot be looked up either', () => {
  const small = () => [new File(['a'], 'a.txt')]

  it.each([true, false])('is a contract that is not known to be sent: it is looked up again, and when it was not its documents go (%s)', async (isDone) => {
    const { frodo, sams } = await aContract()
    let uploads = 0
    droppingAt(frodo, (asked) => isUpload(asked) && ++uploads === 2, isDone)
    const toSend = { contract: newContract({ title: 'A second one', files: small() }), signer: frodo.signer, sendTo: { [sam]: sams.drive.publicKeyJwk } }

    const failed = await sendContract(identity, toSend).catch((e) => e)

    expect(failureInWords('Not sent', identity, failed)).toBe("It isn't known whether it was sent. It is looked up again when you are back.")
    await expect(lookUpSent(identity, toSend, failed.contractId), 'while the connection is down').rejects.toThrow()
    expect(documentsIn(frodo), 'they are what it would need').toHaveLength(2)
    frodo.here()
    const sent = await lookUpSent(identity, toSend, failed.contractId)
    expect(sent).toEqual(isDone ? { title: 'A second one', to: [sam], notSentTo: [], notKnown: true } : undefined)
    expect([contractsIn(frodo).length, documentsIn(frodo).length]).toEqual(isDone ? [2, 2] : [1, 1])
  })

  it('leaves the contract it replaces as it was', async () => {
    const { frodo, sams } = await aContract()
    const old = await contractAt(frodo)
    let uploads = 0
    droppingAt(frodo, (asked) => isUpload(asked) && ++uploads === 2, true)
    const toSend = { contract: newContract({ files: small() }), sendTo: { [sam]: sams.drive.publicKeyJwk }, replacing: { contract: old, message: '' } }
    const { contractId } = await sendContract(identity, toSend).catch((e) => e)
    frodo.here()

    const sent = await lookUpSent(identity, toSend, contractId)

    expect(failureInWords('Not cancelled', identity, sent?.replaced?.failed)).toBe('Not cancelled. It is not known whether anybody was sent the new one.')
    expect((await listContracts(frodo.client)).map((one) => one.cancelled)).toEqual([undefined, undefined])
  })

  it.each([
    ['cancelled', true],
    ['cancelled', false],
    ['signed', true],
    ['sent', true],
  ] as const)('is a contract that is not known to be %s; the next reading says whether it was: %s', async (what, isDone) => {
    const { frodo } = await aContract([identity, sam], what !== 'signed')
    const { contract, opened } = await openedAt(frodo)
    droppingAt(frodo, isChange, isDone)

    const work = { cancelled: () => cancelContract(identity, contract, ''), signed: () => signOwnContract(identity, contract, opened, frodo.signer), sent: () => remindSigners(identity, contract) }[what]
    const failed = await work().catch((e) => e)

    expect(failed).toBeInstanceOf(NotKnown)
    expect(failed.message).toBe(`It isn't known whether it was ${what}.`)
    frodo.here()
    const now = await contractAt(frodo)
    expect(!!{ cancelled: now.cancelled, signed: now.signed.length, sent: now.reminded }[what]).toBe(isDone)
  })

  it('is no failure of taking answers in: the next reading does it', async () => {
    const { frodo, sams } = await aContract()
    await sign(sams)
    frodo.receive(answersIn(sams)[0])
    droppingAt(frodo, isChange, true)
    const { here } = frodo

    const came = await takeInAt({ ...frodo, here: () => {} })

    expect([...came.values()]).toEqual([{ unusable: [], failed: undefined }])
    expect(answersIn(frodo)).toHaveLength(1)
    await takeInAt({ ...frodo, here })
    expect(answersIn(frodo)).toEqual([])
    expect((await contractAt(frodo)).signed).toEqual([identity, sam])
  })

  it('is not looked up when the identity refused it: it was not done', async () => {
    const { frodo } = await aContract()
    const contract = await contractAt(frodo)
    vi.stubGlobal('fetch', async (...given: Parameters<typeof frodo.fetch>) => {
      const request = new Request(...given)
      if (!isChange(`${request.method} `)) return frodo.fetch(request)
      vi.stubGlobal('fetch', () => Promise.reject(new TypeError('fetch failed')))
      return Response.json({ title: 'No access', status: 403 }, { status: 403 })
    })

    const refused = await cancelContract(identity, contract, '').catch((e) => e)

    expect(failureInWords('Not cancelled', identity, refused)).toBe('Not cancelled. frodo.dotyou.cloud refused: No access (403)')
  })
})

describe('the signature of the organizer, when the contract is another by then', () => {
  it('goes to it as it is now: a signature that was taken in since stays in it', async () => {
    const made = await aContract(three, false)
    const { contract, opened } = await openedAt(made.frodo)
    await signedBySam(made)
    made.frodo.here()

    await signOwnContract(identity, contract, opened, made.frodo.signer)

    expect((await contractAt(made.frodo)).signed.toSorted()).toEqual([identity, sam])
    expect((await openedAt(made.frodo)).opened.envelope?.Signatures).toHaveLength(2)
  })

  it.each<[string, string, (frodo: Side) => Promise<unknown>]>([
    ['cancelled', 'frodo.dotyou.cloud cancelled it in the meantime.', async (frodo) => cancelContract(identity, await contractAt(frodo), '')],
    ['signed', 'You have signed already.', sign],
  ])('is not given a second time, or to one that is over: it was %s in another tab', async (_, why, elsewhere) => {
    const { frodo } = await aContract([identity, sam], false)
    const { contract, opened } = await openedAt(frodo)
    await elsewhere(frodo)
    const { versionTag } = contractsIn(frodo)[0]

    await expect(signOwnContract(identity, contract, opened, frodo.signer)).rejects.toThrow(why)

    expect(contractsIn(frodo)[0].versionTag).toBe(versionTag)
  })

  it('is not made with a key that the identity does not publish any more: in a contract that is out, and in a new one', async () => {
    const { frodo, asked } = await aContract([identity, sam], false)
    const { contract, opened } = await openedAt(frodo)
    frodo.signingKeys[identity] = (await signerWithANewKey(identity)).publicKeyJwk
    const files = frodo.files.length

    const line = 'Your identity has another signing key now. Sign out and in again.'
    await expect(signOwnContract(identity, contract, opened, frodo.signer)).rejects.toThrow(line)
    await expect(sendFrom(frodo, asked)).rejects.toThrow(line)

    expect(frodo.files).toHaveLength(files)
    await sendFrom(frodo, asked, { signers: [sam] }, false)
    expect(frodo.files, 'one that Frodo does not sign goes out').toHaveLength(files + 2)
  })
})
