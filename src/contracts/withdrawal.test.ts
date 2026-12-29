import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { canonicalJsonBytes, checkIntact, contentFromBytes, contentMatches, createEnvelope, signEnvelope, type NewEnvelope, type SignedEnvelope } from '../envelope'
import { signerWithANewKey, utf8 } from '../envelope/testSupport'
import { changeContract, readList } from '../files/drive'
import { ContractChanged, failureInWords, NotDone, NotKnown } from '../files/refusal'
import { answersIn, contractsIn, identity, listAnswers, merry, sam } from '../files/testSupport'
import { signContract, withdrawSignature } from './answerContract'
import { cancelContract, signOwnContract } from './organizeContract'
import { standingOf } from './standing'
import { aContract, deliver, droppingAt, isChange, isUpload, openedAt, sign, takeInAt, type Side } from './testSupport'
import { whereItStands } from './whereItStands'
import { makeWithdrawal, whyNotWithdrawn } from './withdrawal'

type Made = Awaited<ReturnType<typeof aContract>>
const three = [identity, sam, merry]

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

// As the screen has it, by what was checked
const seenAt = async (at: Side) => {
  const { contract, opened } = await openedAt(at)
  const standing = standingOf(opened.known, at.name, await listAnswers(at.client))
  return { contract, opened, ...standing, of: Object.fromEntries(standing.signers.map(({ identity: who, is, note }) => [who, note === undefined ? is : `${is}: ${note}`])) }
}
const withdraw = async (at: Side, note = '') => withdrawSignature(at.name, (await openedAt(at)).contract, note, at.signer)
// What somebody answered reaches Frodo, whose app takes it in, and the others get what that changed
const arrives = async ({ frodo, asked }: Made, ...who: string[]) => {
  for (const name of who) frodo.receive(answersIn(asked[name]).at(-1)!)
  await takeInAt(frodo)
  deliver(contractsIn(frodo)[0], asked)
}
const signedBy = async (made: Made, ...who: string[]) => {
  for (const name of who) {
    await sign(made.asked[name])
    await arrives(made, name)
  }
}

describe('a withdrawal', () => {
  const contract = async () =>
    createEnvelope({ type: 'contract', contents: [await contentFromBytes('a.txt', utf8('a'))], signers: [identity, sam], additionalInfo: { title: 'A', organizer: identity, contractId: 'an-id' } })

  it('is an envelope of its own, signed by who withdraws, over the canonical JSON of the envelope of the contract', async () => {
    const { Envelope: envelope } = await contract()

    const withdrawal = await makeWithdrawal(envelope, await signerWithANewKey(sam))

    const { Contents: contents, ...rest } = withdrawal.Envelope
    expect(rest).toEqual({ Version: 1, EnvelopeType: 'withdrawal', TimeStamp: expect.any(String), Signers: [sam], AdditionalInfo: { contractId: 'an-id', organizer: identity } })
    expect(contents).toHaveLength(1)
    expect(await contentMatches(contents[0], canonicalJsonBytes(envelope))).toBe(true)
    expect(await checkIntact(withdrawal)).toEqual({ intact: true, complete: true })
    expect(await whyNotWithdrawn(withdrawal, sam, envelope)).toBeUndefined()
  })

  it.each<[string, (envelope: SignedEnvelope['Envelope']) => Promise<Partial<NewEnvelope>>]>([
    ['is another kind of envelope', async () => ({ type: 'contract' })],
    ['has a kind of its own', async () => ({ subType: 'in part' })],
    ['says more than which contract it is', async () => ({ additionalInfo: { contractId: 'an-id', organizer: identity, but: 'I keep the boat' } })],
    ['names another organizer', async () => ({ additionalInfo: { contractId: 'an-id', organizer: merry } })],
    ['has a second content', async (envelope) => ({ contents: [await contentFromBytes('Envelope', canonicalJsonBytes(envelope)), await contentFromBytes('b', utf8('b'))] })],
    ['has its content under another name', async (envelope) => ({ contents: [await contentFromBytes('contract', canonicalJsonBytes(envelope))] })],
    ['is for others to sign too', async () => ({ signers: [sam, merry] })],
  ])('is none when it %s', async (_, change) => {
    const { Envelope: envelope } = await contract()
    const contents = [await contentFromBytes('Envelope', canonicalJsonBytes(envelope))]
    const parts = { type: 'withdrawal', contents, signers: [sam], additionalInfo: { contractId: 'an-id', organizer: identity }, ...(await change(envelope)) }
    const made = await signEnvelope(createEnvelope(parts), await signerWithANewKey(sam))

    expect(await whyNotWithdrawn(made, sam, envelope)).toBe('the withdrawal in it is not one of theirs from this contract')
  })

  it('is none that nobody signed, or that is signed in a role', async () => {
    const { Envelope: envelope } = await contract()
    const signer = await signerWithANewKey(sam)

    expect(await whyNotWithdrawn({ ...(await makeWithdrawal(envelope, signer)), Signatures: [] }, sam, envelope)).toBe('Nobody has signed the envelope')
    expect(await whyNotWithdrawn(await makeWithdrawal(envelope, { ...signer, role: 'witness' }), sam, envelope)).toBe('the withdrawal in it is not one this app understands')
  })
})

describe('who signed and withdraws', () => {
  it('tells the organizer, whose app takes the signature out and tells everybody; the note is for the organizer alone', async () => {
    const made = await aContract(three)
    await signedBy(made, sam)
    const { frodo, sams } = made

    await withdraw(sams, ' I found another boat. ')

    const [, sent] = answersIn(sams)
    expect(sent.transitOptions).toMatchObject({ recipients: [identity], useAppNotification: true, appNotificationOptions: { unEncryptedMessage: 'sam.dotyou.cloud answered your request for a signature' } })
    expect(sent.sentInTheClear).not.toMatch(/withdr|boat/)
    expect(await seenAt(sams), 'at once').toMatchObject({ is: 'waiting for others', answered: 'withdrawn', youSigned: false, may: { sign: true, withdraw: false } })
    await arrives(made, sam)

    expect((await seenAt(frodo)).of).toEqual({ [identity]: 'signed', [sam]: 'withdrew: I found another boat.', [merry]: 'not signed' })
    expect((await seenAt(made.asked[merry])).of).toEqual({ [identity]: 'signed', [sam]: 'withdrew', [merry]: 'not signed' })
    expect(JSON.stringify((await openedAt(made.asked[merry])).contract)).not.toContain('boat')
    const now = await seenAt(sams)
    expect(now.of[sam]).toBe('withdrew: I found another boat.')
    expect(now.opened.envelope!.Signatures.map((one) => one.Identity)).toEqual([identity])
    expect(now.opened.known.organizerDid, 'nothing was changed behind his back').toBeUndefined()
  })

  it('can sign again, before the organizer took it out and after: the last one counts', async () => {
    for (const isTakenOut of [false, true]) {
      const made = await aContract(three)
      await signedBy(made, sam)
      await withdraw(made.sams)
      if (isTakenOut) await arrives(made, sam)
      const [first] = answersIn(made.sams)

      await sign(made.sams)
      const [, withdrawn, again] = answersIn(made.sams)
      if (!isTakenOut) made.frodo.receive(withdrawn)
      made.frodo.receive(again)
      await arrives(made)

      const seen = await seenAt(made.sams)
      expect([seen.of[sam], seen.answered, seen.may.withdraw]).toEqual(['signed', undefined, true])
      expect(first.fileId).not.toBe(again.fileId)
      expect(answersIn(made.frodo), 'nothing of it stays with the organizer').toEqual([])
      expect((await seenAt(made.asked[merry])).contract.withdrawn).toHaveProperty([sam])
    }
  })

  it.each<[string, (made: Made) => Promise<unknown>]>([
    ['everybody has signed', async (made) => signedBy(made, merry)],
    ['the deadline is over', async () => vi.useFakeTimers({ toFake: ['Date'], now: Date.parse('2027-02-01T12:00:00Z') })],
    ['it is cancelled', async ({ frodo, asked }) => cancelContract(identity, (await openedAt(frodo)).contract, '').then(() => deliver(contractsIn(frodo)[0], asked))],
    ['it is removed', async ({ frodo, sams }) => sams.takenBack(contractsIn(frodo)[0])],
    [
      'it is changed',
      async ({ frodo, asked, sams }) => {
        const { contract, opened } = await openedAt(frodo)
        await changeContract(frodo.client, contract, { envelope: { ...opened.envelope!, Signatures: [] } }, { recipients: [sam], sendTo: { [sam]: sams.drive.publicKeyJwk } })
        deliver(contractsIn(frodo)[0], asked)
      },
    ],
  ])('may when %s, and reads whether they can sign again', async (state, happens) => {
    const made = await aContract(three)
    await signedBy(made, sam)
    await happens(made)
    expect((await seenAt(made.sams)).may.withdraw).toBe(true)
    const line = async () => {
      const seen = await seenAt(made.sams)
      return whereItStands(seen.opened.known, sam, seen, undefined, [{ answer: 'withdrawn', to: {} }])
    }

    await withdraw(made.sams)

    expect((await seenAt(made.sams)).of[sam]).toBe('withdrew')
    const isOver = ['it is cancelled', 'it is removed', 'it is changed'].includes(state)
    const told = `${identity} is told.${isOver ? '' : ' You can sign again.'}`
    expect(await line()).toEqual(state === 'it is cancelled' ? undefined : { icon: 'cancel', title: 'You withdrew your signature', text: told })
    if (state === 'it is removed' || state === 'it is changed') return
    await arrives(made, sam)
    expect((await openedAt(made.frodo)).contract.signed).not.toContain(sam)
  })

  it('stays listed once, with what they signed and that they withdrew, when its organizer takes it away', async () => {
    const made = await aContract(three)
    await sign(made.sams)
    await withdraw(made.sams)
    made.sams.takenBack(contractsIn(made.frodo)[0])

    expect((await readList((made.sams.here(), made.sams.client))).contracts).toHaveLength(1)
    expect(await seenAt(made.sams)).toMatchObject({ youSigned: false, may: { sign: false, withdraw: false }, opened: { known: { organizerDid: 'removed' } } })
  })

  it('is no reason for who signed with them to say that the organizer changed it', async () => {
    const made = await aContract(three)
    await signedBy(made, sam, merry) // Merry signed what had the signature of Sam
    await withdraw(made.sams)
    await arrives(made, sam)

    expect(await seenAt(made.asked[merry])).toMatchObject({ youSigned: true, withdrew: [sam], opened: { known: { organizerDid: undefined, signed: [identity, merry] } } })
  })

  it('does so once from two tabs: the second one is told', async () => {
    const made = await aContract()
    await sign(made.sams)
    const { contract } = await openedAt(made.sams)
    await withdraw(made.sams)

    const refused = await withdrawSignature(sam, contract, '', made.sams.signer).catch((e) => e)

    expect(refused).toBeInstanceOf(ContractChanged)
    expect(failureInWords('Not withdrawn', sam, refused)).toBe('Not withdrawn. You have withdrawn your signature already.')
    expect(answersIn(made.sams)).toHaveLength(2)
  })

  it('has nothing to withdraw without having signed, and signs no withdrawal with a key they do not publish', async () => {
    const { sams } = await aContract()
    await expect(withdraw(sams)).rejects.toThrow('You have not signed it.')
    await sign(sams)
    sams.signingKeys[sam] = (await signerWithANewKey(sam)).publicKeyJwk
    await expect(withdraw(sams)).rejects.toBeInstanceOf(NotDone)
    expect(answersIn(sams).length).toBe(1)
  })

  it.each([true, false])('does not know whether they did when the answer is lost and cannot be looked up; the next reading says: %s', async (isDone) => {
    const made = await aContract()
    await sign(made.sams)
    const { contract } = await openedAt(made.sams)
    droppingAt(made.sams, isUpload, isDone)

    const failed = await withdrawSignature(sam, contract, '', made.sams.signer).catch((e) => e)

    expect(failed).toBeInstanceOf(NotKnown)
    expect(failed.message).toBe("It isn't known whether it was withdrawn.")
    expect((await seenAt(made.sams)).answered).toBe(isDone ? 'withdrawn' : 'signed')
  })

  it('did or did not, and nothing in between, at whatever step the connection drops: the next reading says', async () => {
    const made = await aContract(three)
    await signedBy(made, sam)
    const { contract } = await openedAt(made.sams)
    // Each request of it in turn is the one that is not answered, until there is none that is not
    for (let step = 0; ; step++) {
      let count = 0
      droppingAt(made.sams, () => count++ === step, false)
      const failed = await withdrawSignature(sam, contract, '', made.sams.signer).catch((e) => e)
      if (failed) expect(await seenAt(made.sams), `step ${step}`).toMatchObject({ youSigned: true, may: { withdraw: true } })
      else {
        expect(step).toBeGreaterThan(4)
        break
      }
    }
    expect((await seenAt(made.sams)).answered).toBe('withdrawn')
    expect(answersIn(made.sams)).toHaveLength(2)
  })

  it('is not told to an organizer who cannot be sent to: the signature stands, and that is said', async () => {
    const { sams } = await aContract()
    await sign(sams)
    delete sams.connections[0].drive

    await expect(withdraw(sams)).rejects.toThrow('frodo.dotyou.cloud does not have the app.')

    expect((await seenAt(sams)).youSigned).toBe(true)
  })
})

describe('the organizer who signed and withdraws', () => {
  it('keeps the signed withdrawal, goes to nobody with it, and the next reading takes the signature out and tells everybody', async () => {
    const made = await aContract(three)
    const { frodo, asked } = made

    await withdraw(frodo)

    const [kept] = answersIn(frodo)
    expect(kept.transitOptions?.recipients ?? []).toEqual([])
    expect((await seenAt(frodo)).of[identity]).toBe('withdrew')
    expect([...(await takeInAt(frodo)).values()]).toEqual([{ unusable: [], isChanged: true }])
    deliver(contractsIn(frodo)[0], asked)
    for (const at of [frodo, ...Object.values(asked)]) expect((await seenAt(at)).of[identity], at.name).toBe('withdrew')
    expect(answersIn(frodo)).toHaveLength(1)
  })

  it('can sign again, before it was taken out and after, and the next reading leaves it in', async () => {
    for (const isTakenOut of [false, true]) {
      const made = await aContract(three)
      await withdraw(made.frodo)
      if (isTakenOut) await takeInAt(made.frodo)

      await sign(made.frodo)
      await takeInAt(made.frodo)

      expect(await seenAt(made.frodo)).toMatchObject({ youSigned: true, may: { withdraw: true, sign: false }, contract: { signed: [identity] } })
      expect(answersIn(made.frodo)).toEqual([])
    }
  })

  it('has it taken out by a later reading when the connection drops in between', async () => {
    const made = await aContract(three)
    await withdraw(made.frodo)
    droppingAt(made.frodo, isChange, false)
    await takeInAt({ ...made.frodo, here: () => {} })
    expect((await openedAt(made.frodo)).contract.signed).toEqual([identity])

    await takeInAt(made.frodo)

    expect((await openedAt(made.frodo)).contract).toMatchObject({ signed: [], withdrawn: { [identity]: expect.any(String) } })
  })
})

describe('the order of a signature and a withdrawal', () => {
  beforeEach(() => void vi.useFakeTimers({ toFake: ['Date'], now: Date.parse('2026-12-29T12:00:00Z') }))
  const later = () => vi.advanceTimersByTime(60_000)

  it.each(['signed', 'withdrawn'] as const)('is that in which they were signed, whichever is late on its way: the one that says %s', async (late) => {
    const made = await aContract(three)
    const { frodo, sams } = made
    await sign(sams)
    later()
    await withdraw(sams)
    if (late === 'withdrawn') {
      later()
      await sign(sams)
    }
    const [first, withdrawal, again] = answersIn(sams)
    const [inTime, delayed] = late === 'signed' ? [withdrawal, first] : [again, withdrawal]
    frodo.receive(inTime)
    await takeInAt(frodo)

    frodo.receive(delayed)
    const [came] = [...(await takeInAt(frodo)).values()]

    const what = late === 'signed' ? 'signature' : 'withdrawal'
    const reason = late === 'signed' ? 'they withdrew after it' : 'they signed after it'
    expect(came, 'it is deleted, and that is told').toEqual({ unusable: [], unused: [{ fileId: expect.any(String), from: sam, what, reason }] })
    expect((await openedAt(frodo)).contract.signed).toEqual(late === 'signed' ? [identity] : [identity, sam])
    expect(answersIn(frodo).map((one) => one.appData.uniqueId), 'what says that he withdrew, as long as he did').toEqual(late === 'signed' ? [withdrawal.appData.uniqueId] : [])
  })

  it('holds also for a signature that arrives after both the withdrawal and the one that followed it were taken in', async () => {
    const made = await aContract(three)
    const { frodo, sams } = made
    await signedBy(made, sam)
    for (const does of [withdraw, sign]) {
      later()
      await does(sams)
      await arrives(made, sam)
    }
    const { versionTag } = contractsIn(frodo)[0]
    frodo.receive({ ...answersIn(sams)[0] })

    expect([...(await takeInAt(frodo)).values()]).toMatchObject([{ unusable: [], unused: [{ from: sam, what: 'signature', reason: 'they withdrew after it' }] }])

    expect([contractsIn(frodo)[0].versionTag, answersIn(frodo).length]).toEqual([versionTag, 0])
  })

  // The second device is ten minutes behind the first
  it('is that in which they did it, also with two devices whose clocks are apart', async () => {
    const made = await aContract(three)
    const { frodo, sams } = made
    const clocks = ['2026-12-29T12:10:00Z', '2026-12-29T12:00:30Z', '2026-12-29T12:01:00Z']
    for (const [i, does] of [sign, withdraw, sign].entries()) {
      vi.setSystemTime(Date.parse(clocks[i]))
      await does(sams)
      frodo.receive(answersIn(sams).at(-1)!)
      await takeInAt(frodo)
      expect((await openedAt(frodo)).contract.signed, `${i}`).toEqual(i === 1 ? [identity] : [identity, sam])
    }
    expect((await openedAt(frodo)).contract.withdrawn).toEqual({ [sam]: '2026-12-29T12:10:01Z' })
    expect((await openedAt(frodo)).opened.signers.find((one) => one.identity === sam)?.signedAt).toBe('2026-12-29T12:10:02Z')
    vi.setSystemTime(Date.parse('2026-12-29T12:30:00Z'))
    await withdraw(sams)
    expect((await seenAt(sams)).answered).toBe('withdrawn')
    frodo.receive(answersIn(sams).at(-1)!)
    await takeInAt(frodo)
    expect((await openedAt(frodo)).contract.withdrawn, 'by the clock when that is later').toEqual({ [sam]: '2026-12-29T12:30:00Z' })
  })

  it('is that of the organizer too, whose own is in the contract, and nobody signs before the contract was made', async () => {
    const made = await aContract(three)
    vi.setSystemTime(Date.parse('2026-12-29T11:00:00Z')) // an hour behind
    await withdraw(made.frodo)
    await takeInAt(made.frodo)
    expect((await openedAt(made.frodo)).contract).toMatchObject({ signed: [], withdrawn: { [identity]: '2026-12-29T12:00:01Z' } })
    await sign(made.frodo)
    await takeInAt(made.frodo)
    expect((await openedAt(made.frodo)).opened.signers[0].signedAt).toBe('2026-12-29T12:00:02Z')
    await sign(made.sams)
    expect((answersIn(made.sams).length, (await openedAt(made.sams)).opened.answer?.signature)).toMatchObject({ TimeStamp: '2026-12-29T12:00:01Z' })
  })

  it.each([true, false])('leaves the old signature of the organizer out when their new one is not stored, and the new one in when only the withdrawal could not be deleted: %s', async (isStored) => {
    const made = await aContract(three)
    const { frodo } = made
    later()
    await withdraw(frodo)
    later()
    const { contract, opened } = await openedAt(frodo)
    vi.stubGlobal('fetch', (...given: Parameters<typeof frodo.fetch>) => {
      const request = new Request(...given)
      const fails = isStored ? request.url.endsWith('/hard-delete') : request.method === 'PATCH'
      return fails ? Promise.resolve(Response.json({ title: 'No', status: 403 }, { status: 403 })) : frodo.fetch(request)
    })
    const failed = await signOwnContract(identity, contract, opened, frodo.signer).catch((e) => e)
    expect(failed === undefined).toBe(isStored)

    expect(answersIn(frodo), 'it is there still').toHaveLength(1)
    await takeInAt(frodo)

    expect((await seenAt(frodo)).of[identity]).toBe(isStored ? 'signed' : 'withdrew')
    expect((await openedAt(frodo)).contract.signed).toEqual(isStored ? [identity] : [])
    expect(answersIn(frodo)).toHaveLength(isStored ? 0 : 1)
  })
})

describe('signing in a tab that does not know of the withdrawal in another', () => {
  it('counts after it, as that is what was asked last', async () => {
    const made = await aContract([identity, sam], false)
    const own = await openedAt(made.frodo)
    await sign(made.frodo)
    await withdraw(made.frodo)
    await signOwnContract(identity, own.contract, own.opened, made.frodo.signer)
    await takeInAt(made.frodo)
    expect((await openedAt(made.frodo)).contract.signed).toEqual([identity])

    const { contract, opened } = await openedAt(made.sams)
    await sign(made.sams)
    await withdraw(made.sams)
    await signContract(sam, contract, opened, made.sams.signer)
    expect((await seenAt(made.sams)).answered).toBe('signed')
  })
})
