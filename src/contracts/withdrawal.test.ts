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
import { makeWithdrawal, whyNotWithdrawn } from './withdrawal'

type Made = Awaited<ReturnType<typeof aContract>>
const three = [identity, sam, merry]

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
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

  it('may when everybody has signed, after the deadline, and when it is cancelled, removed or changed', async () => {
    const states: [string, (made: Made) => Promise<unknown>][] = [
      ['everybody signed', async (made) => signedBy(made, merry)],
      ['the deadline is over', async () => vi.useFakeTimers({ toFake: ['Date'], now: Date.parse('2027-02-01T12:00:00Z') })],
      ['cancelled', async ({ frodo, asked }) => cancelContract(identity, (await openedAt(frodo)).contract, '').then(() => deliver(contractsIn(frodo)[0], asked))],
      ['removed', async ({ frodo, sams }) => sams.takenBack(contractsIn(frodo)[0])],
      [
        'changed',
        async ({ frodo, asked, sams }) => {
          const { contract, opened } = await openedAt(frodo)
          await changeContract(frodo.client, contract, { envelope: { ...opened.envelope!, Signatures: [] } }, { recipients: [sam], sendTo: { [sam]: sams.drive.publicKeyJwk } })
          deliver(contractsIn(frodo)[0], asked)
        },
      ],
    ]
    for (const [state, happens] of states) {
      const made = await aContract(three)
      await signedBy(made, sam)
      await happens(made)
      expect((await seenAt(made.sams)).may.withdraw, state).toBe(true)

      await withdraw(made.sams)

      expect((await seenAt(made.sams)).of[sam], state).toBe('withdrew')
      vi.useRealTimers()
      if (state === 'removed' || state === 'changed') continue
      await arrives(made, sam)
      expect((await openedAt(made.frodo)).contract.signed, state).not.toContain(sam)
    }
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
    expect([...(await takeInAt(frodo)).values()]).toEqual([{ unusable: [], sent: { to: [sam, merry], notSentTo: [] } }])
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
