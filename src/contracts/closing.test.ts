import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { checkIntact, closeEnvelope, signEnvelope, withoutSignatureOf, type CurrentKeyOf, type SignedEnvelope } from '../envelope'
import { jwkOf, signerWithANewKey } from '../envelope/testSupport'
import { changeContract, contractReader, readList, storeAnswer } from '../files/drive'
import type { KeptUpload } from '../files/fakeIdentity'
import { ContractChanged, failureInWords, NotDone, NotKnown } from '../files/refusal'
import { answersIn, contractsIn, documentsIn, identity, listAnswers, merry, sam } from '../files/testSupport'
import { withdrawSignature } from './answerContract'
import { contractChecks } from './checkContracts'
import { historyOf } from './history'
import { openContract } from './openContract'
import { cancelContract, closeContract } from './organizeContract'
import { standingOf } from './standing'
import { effectInWords, whereItStands } from './whereItStands'
import { makeWithdrawal } from './withdrawal'
import { aContract, closeAt, deliver, droppingAt, isChange, openedAt, sendFrom, sign, takeInAt, type Side } from './testSupport'

// Frodo's contract with Sam and Merry, which each of them signs, and Frodo closes

type Made = Awaited<ReturnType<typeof aContract>>
const pippin = 'pippin.dotyou.cloud'
const three = [identity, sam, merry]

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const arrives = async ({ frodo, asked }: Made, ...who: string[]) => {
  for (const name of who) frodo.receive(answersIn(asked[name]).at(-1)!)
  await takeInAt(frodo)
  deliver(contractsIn(frodo)[0], asked)
}
const signedByAll = async (signers = three) => {
  const made = await aContract(signers)
  for (const name of signers.slice(1)) {
    await sign(made.asked[name])
    await arrives(made, name)
  }
  return made
}
const closed = async () => {
  const made = await signedByAll()
  await closeAt(made.frodo)
  deliver(contractsIn(made.frodo)[0], made.asked)
  return made
}
const withdraw = async (at: Side, note = '') => withdrawSignature(at.name, (await openedAt(at)).contract, note, at.signer)
const seenAt = async (at: Side) => {
  const { contract, opened } = await openedAt(at)
  return { contract, opened, ...standingOf(opened.known, at.name, await listAnswers(at.client)) }
}
const everybody = ({ frodo, asked }: Made) => [frodo, ...Object.values(asked)]
const why = async (work: Promise<unknown>) => failureInWords('Not closed', identity, await work.catch((e) => e))
// Something keeps its identity from answering this
const failing = (at: Side, isIt: (url: URL) => boolean) => {
  at.here()
  vi.stubGlobal('fetch', (...given: Parameters<typeof at.fetch>) => {
    const request = new Request(...given)
    return isIt(new URL(request.url)) ? Promise.reject(new TypeError('fetch failed')) : at.fetch(request)
  })
}

describe('a contract that everybody has signed', () => {
  it('is in effect once its organizer closes it, for everybody, and nobody can take that back', async () => {
    const made = await signedByAll()
    for (const at of everybody(made)) expect(await seenAt(at), at.name).toMatchObject({ is: at.name === identity ? 'waiting for you' : 'waiting for others', may: { withdraw: true, close: at.name === identity } })

    await closeAt(made.frodo)

    expect(contractsIn(made.frodo)[0]).toMatchObject({ sentPayloads: ['envelope'], transitOptions: { recipients: [sam, merry] } })
    deliver(contractsIn(made.frodo)[0], made.asked)
    for (const at of everybody(made)) {
      const { opened, contract, ...standing } = await seenAt(at)
      expect(standing, at.name).toMatchObject({ is: 'in effect', youSigned: true, may: { withdraw: false, sign: false, decline: false, close: false, cancel: false, remind: false } })
      expect(await checkIntact(opened.envelope!)).toEqual({ intact: true, complete: true })
      expect(opened.envelope!.NotariusPublicus.map((one) => one.Identity)).toEqual([identity])
      await expect(withdrawSignature(at.name, contract, '', at.signer), at.name).rejects.toThrow('frodo.dotyou.cloud closed it in the meantime.')
      await expect(sign(at), at.name).rejects.toBeInstanceOf(ContractChanged)
    }
    const { contract } = await openedAt(made.frodo)
    await expect(cancelContract(identity, contract, '')).rejects.toThrow('It is closed already.')
  })

  it('is closed by an organizer who does not sign it too', async () => {
    const made = await aContract([sam, merry], false)
    for (const name of [sam, merry]) {
      await sign(made.asked[name])
      await arrives(made, name)
    }

    await closeAt(made.frodo)
    deliver(contractsIn(made.frodo)[0], made.asked)

    for (const at of everybody(made)) expect((await seenAt(at)).is, at.name).toBe('in effect')
  })

  it('is not closed before that, once it is cancelled, or a second time from another tab', async () => {
    const open = await aContract(three)
    const { contract, opened } = await openedAt(open.frodo)
    const close = () => closeContract(identity, contract, opened, open.frodo.signer)
    expect(await why(close())).toBe('Not closed. It waits for sam.dotyou.cloud, merry.dotyou.cloud.')
    await cancelContract(identity, contract, '')
    expect(await why(close())).toBe('Not closed. It is cancelled already.')

    const made = await signedByAll()
    const read = await openedAt(made.frodo)
    await closeAt(made.frodo)
    const { versionTag } = contractsIn(made.frodo)[0]
    expect(await why(closeContract(identity, read.contract, read.opened, made.frodo.signer))).toBe('Not closed. It is closed already.')
    expect(contractsIn(made.frodo)[0].versionTag).toBe(versionTag)
  })
})

describe('a withdrawal that arrives while the question to close it is open', () => {
  it.each<[string, (made: Made) => Promise<unknown>, string]>([
    ['of a signer', async (made) => made.frodo.receive((await withdraw(made.sams), answersIn(made.sams).at(-1)!)), sam],
    ['of the organizer, in another tab', async (made) => withdraw(made.frodo), identity],
  ])('comes first, and it is not closed: %s', async (_, meanwhile, who) => {
    const made = await signedByAll()
    const { contract, opened } = await openedAt(made.frodo)
    await meanwhile(made)
    made.frodo.here()

    const refused = await closeContract(identity, contract, opened, made.frodo.signer).catch((e) => e)

    expect(refused).toBeInstanceOf(ContractChanged)
    expect(refused.message).toBe(`${who} withdrew the signature in the meantime.`)
    expect(contractsIn(made.frodo)[0].versionTag).toBe(contract.versionTag)
    await takeInAt(made.frodo)
    expect(await seenAt(made.frodo)).toMatchObject({ waits: true, withdrew: who === identity ? [] : [who], may: { close: false } })
  })

  it('and is signed again is no reason against it, once that is taken in', async () => {
    const made = await signedByAll()
    await withdraw(made.sams)
    await sign(made.sams)
    for (const answer of answersIn(made.sams).slice(-2)) made.frodo.receive(answer)

    expect(await why(closeAt(made.frodo))).toBe('Not closed. Another signature came in the meantime.')

    await takeInAt(made.frodo)
    await closeAt(made.frodo)
    expect((await seenAt(made.frodo)).is).toBe('in effect')
  })

  it.each<[string, (file: KeptUpload) => void]>([
    ['its key does not', (file) => void (file.keyHeader = { ...file.keyHeader, encryptedAesKey: btoa('no key') })],
    ['its content does not', (file) => void (file.content = btoa('damaged'))],
  ])('and does not open here is not passed over: it is not closed, and that is why; what somebody who is not on it left is none: %s', async (_, damage) => {
    const made = await signedByAll()
    await withdraw(made.sams)
    const withdrawal = answersIn(made.sams).at(-1)!
    made.frodo.receive({ ...withdrawal, from: pippin })
    damage(answersIn(made.frodo)[0])
    made.frodo.receive(withdrawal)
    damage(answersIn(made.frodo)[1])

    expect(await why(closeAt(made.frodo))).toBe('Not closed. What sam.dotyou.cloud answered does not open in this browser, and it can be that they withdrew.')

    expect((await seenAt(made.frodo)).closed).toBeUndefined()
    made.frodo.files.splice(made.frodo.files.indexOf(answersIn(made.frodo)[1]), 1)
    await closeAt(made.frodo)
    expect((await seenAt(made.frodo)).is).toBe('in effect')
  })

  it('and is the organizer’s own, and does not open here, is not passed over either', async () => {
    const made = await signedByAll()
    await withdraw(made.frodo)
    answersIn(made.frodo)[0].content = btoa('damaged')

    expect(await why(closeAt(made.frodo))).toBe('Not closed. What frodo.dotyou.cloud answered cannot be checked now: it does not open in this browser.')
  })

  it('and cannot be read now is not passed over', async () => {
    const made = await signedByAll()
    await withdraw(made.sams)
    made.frodo.receive(answersIn(made.sams).at(-1)!)
    const { contract, opened } = await openedAt(made.frodo)
    const { fileId } = answersIn(made.frodo)[0]
    failing(made.frodo, ({ pathname }) => pathname.includes(`${fileId}/payload`))

    const refused = await closeContract(identity, contract, opened, made.frodo.signer).catch((e) => e)

    expect(refused).toBeInstanceOf(NotDone)
    expect(refused.message).toBe('What sam.dotyou.cloud answered cannot be checked now: the withdrawal in it could not be read.')
  })

  it.each<[string, (made: Made, other: KeptUpload, contractId?: string) => void]>([
    ['is about another contract', ({ frodo }, other, groupId) => frodo.receive({ ...other, appData: { ...other.appData, groupId } })],
    ['comes from somebody who is not on it', ({ frodo }, other, groupId) => frodo.receive({ ...other, from: 'pippin.dotyou.cloud', appData: { ...other.appData, groupId } })],
  ])('does not stop it when it %s', async (_, leave) => {
    const made = await signedByAll()
    const { contract, opened } = await openedAt(made.frodo)
    await sendFrom(made.frodo, made.asked, { title: 'Another one', signers: three })
    // Sam signs that, the newest, and withdraws from it
    await sign(made.sams)
    await withdraw(made.sams)
    leave(made, answersIn(made.sams).at(-1)!, contract.uniqueId)
    made.frodo.here()

    await closeContract(identity, contract, opened, made.frodo.signer)

    expect(contractsIn(made.frodo)[0].versionTag).not.toBe(contract.versionTag)
  })
})

describe('a signature by a clock that is a day ahead', () => {
  it('does not keep the contract from being closed, and the day of the closing is said to be wrong, or not said', async () => {
    const day = 24 * 60 * 60_000
    const made = await aContract(three)
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + day })
    try {
      await sign(made.sams)
      vi.setSystemTime(Date.now() - day)
      await arrives(made, sam)
      await sign(made.asked[merry])
      await arrives(made, merry)

      await closeAt(made.frodo)
      deliver(contractsIn(made.frodo)[0], made.asked)

      for (const at of everybody(made)) {
        const { contract, opened, ...standing } = await seenAt(at)
        expect(standing.is, at.name).toBe('in effect')
        expect(effectInWords(contract.from, at.name, standing)).toBe(`In effect: signed by everyone, closed by ${identity}`)
        expect(historyOf(contract, opened).find((one) => one.what === 'closed')).toMatchObject({ isTimeWrong: true })
      }
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('a withdrawal that arrives after it was closed', () => {
  it('changes nothing: it is kept, told to the organizer as too late with its note, and to who withdrew', async () => {
    const made = await signedByAll()
    await withdraw(made.sams, 'I found another boat.') // on its way
    await closeAt(made.frodo)
    deliver(contractsIn(made.frodo)[0], made.asked)
    made.frodo.receive(answersIn(made.sams).at(-1)!)
    const { versionTag } = contractsIn(made.frodo)[0]

    for (let reading = 0; reading < 2; reading++)
      expect([...(await takeInAt(made.frodo)).values()]).toEqual([{ unusable: [], tooLate: [{ from: sam, note: 'I found another boat.' }] }])

    expect(contractsIn(made.frodo)[0].versionTag).toBe(versionTag)
    expect(answersIn(made.frodo)).toHaveLength(1)
    for (const at of everybody(made)) expect(await seenAt(at), at.name).toMatchObject({ is: 'in effect', withdrewTooLate: at.name === sam, withdrew: [] })
  })

  it('and that was signed again after it is deleted with that signature, and both are told', async () => {
    const made = await signedByAll()
    await withdraw(made.sams)
    await sign(made.sams)
    await closeAt(made.frodo)
    for (const answer of answersIn(made.sams).slice(-2)) made.frodo.receive(answer)

    const [came] = [...(await takeInAt(made.frodo)).values()]

    const reason = 'the contract is closed'
    expect(came).toMatchObject({ unusable: [], tooLate: [], unused: [{ from: sam, what: 'withdrawal', reason }, { from: sam, what: 'signature', reason }] })
    expect(answersIn(made.frodo)).toEqual([])
  })

  it('is told as one that cannot be used when it is made up, and a signature that comes after it is deleted', async () => {
    const made = await signedByAll()
    await withdraw(made.sams)
    const [, withdrawal] = answersIn(made.sams)
    const signature = answersIn(made.asked[merry])[0]
    await closeAt(made.frodo)
    made.frodo.receive({ ...withdrawal, from: merry, appData: { ...withdrawal.appData, uniqueId: crypto.randomUUID() } })
    made.frodo.receive({ ...signature, from: sam, appData: { ...signature.appData, uniqueId: crypto.randomUUID() } })

    const [came] = [...(await takeInAt(made.frodo)).values()]

    expect(came).toEqual({ unusable: [{ from: merry, reason: 'the withdrawal in it is not one of theirs from this contract', notNow: false }], tooLate: [] })
    expect(answersIn(made.frodo).map((one) => one.from)).toEqual([merry])
  })
})

describe('a contract that is closed for who signed it, and installed the app anew since', () => {
  it.each(['published', 'another', 'none'])('goes by the key they publish, as their own answer is gone, and is never rejected: %s', async (key) => {
    const made = await closed()
    const { sams } = made
    sams.files.splice(sams.files.indexOf(answersIn(sams)[0]), 1)
    if (key === 'another') sams.signingKeys[sam] = (await signerWithANewKey(sam)).publicKeyJwk
    if (key === 'none') delete sams.signingKeys[sam]
    sams.here()

    await contractChecks(sam, { checked: () => {}, rejected: () => expect.unreachable(), notRejected: () => expect.unreachable() }).checkAll(await readList(sams.client))

    expect(answersIn(sams)).toEqual([])
    const seen = await seenAt(sams)
    const why = { another: 'the signature of sam.dotyou.cloud is with a key they do not publish now', none: 'sam.dotyou.cloud could not be asked for their key' }
    if (key === 'published') expect(seen).toMatchObject({ is: 'in effect', youSigned: true })
    else expect(effectInWords(identity, sam, seen)).toBe(`Not known to be in effect: ${why[key as keyof typeof why]}`)
  })
})

describe('a contract that is closed over a signature that is not the last one its signer gave', () => {
  it('is no broken one: it is one of theirs, also when the last is with another key', async () => {
    const made = await signedByAll()
    const read = await openedAt(made.frodo)
    await withdraw(made.sams)
    const signer = await signerWithANewKey(sam)
    made.sams.signingKeys[sam] = signer.publicKeyJwk
    made.sams.signer = signer
    await sign(made.sams) // and neither reached Frodo, who asked for the key of Sam before that
    made.frodo.here()
    await closeContract(identity, read.contract, read.opened, made.frodo.signer)
    deliver(contractsIn(made.frodo)[0], made.asked)

    const seen = await seenAt(made.sams)

    expect(seen).toMatchObject({ opened: { notTrusted: undefined, known: { organizerDid: undefined } }, is: 'waiting for others', closed: { is: 'theirs' } })
    expect(effectInWords(identity, sam, seen)).toBe('Not known to be in effect: the signature of sam.dotyou.cloud is with a key they do not publish now')
  })

  it('and that they withdrew later than the closing says stays in effect, and says that they withdrew and it was closed all the same', async () => {
    const made = await closed()
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 60_000 })
    made.sams.here()
    // From a tab that does not know yet that it is closed
    const [answer] = answersIn(made.sams)
    const withdrawal = await makeWithdrawal((await openedAt(made.sams)).opened.envelope!.Envelope, made.sams.signer)
    expect(answer).toBeDefined()
    await storeAnswer(made.sams.client, (await openedAt(made.sams)).contract, { answer: 'withdrawn', withdrawal }, made.frodo.drive.publicKeyJwk)
    vi.useRealTimers()

    const seen = await seenAt(made.sams)

    expect(seen).toMatchObject({ is: 'in effect', withdrewTooLate: true })
    expect(whereItStands(seen.opened.known, sam, seen)?.text).toMatch(/^You withdrew your signature, and frodo\.dotyou\.cloud closed it all the same\./)
  })
})

describe('closing with a signature that does not count', () => {
  const close = async (made: Made, meanwhile: () => unknown) => {
    const { contract, opened } = await openedAt(made.frodo)
    await meanwhile()
    const refused = await closeContract(identity, contract, opened, made.frodo.signer).catch((e) => e)
    expect(contractsIn(made.frodo)[0].versionTag).toBe(contract.versionTag)
    return refused
  }

  it('is not done when a signer has another key by then: they sign again first', async () => {
    const made = await signedByAll()
    const signer = await signerWithANewKey(sam)
    const refused = await close(made, () => everybody(made).forEach((at) => (at.signingKeys[sam] = signer.publicKeyJwk)))
    expect(refused).toBeInstanceOf(ContractChanged)
    expect(refused.message).toBe('sam.dotyou.cloud has another signing key now, and has to sign again first.')
    expect((await seenAt(made.frodo)).may).toMatchObject({ close: false, remind: true })

    made.sams.signer = signer
    await sign(made.sams)
    await arrives(made, sam)
    await closeAt(made.frodo)
    expect((await seenAt(made.frodo)).is).toBe('in effect')
  })

  it('is not done when a signer cannot be asked for their key, or publishes none', async () => {
    const made = await signedByAll()
    const refused = await close(made, () => failing(made.frodo, ({ hostname }) => hostname === merry))
    expect(refused).toBeInstanceOf(NotDone)
    expect(refused.message).toBe('Whether the signature of merry.dotyou.cloud counts is not known now: could not reach merry.dotyou.cloud, or it is not a Homebase identity.')
    const none = await close(made, () => delete made.frodo.signingKeys[merry])
    expect(none.message).toBe('Whether the signature of merry.dotyou.cloud counts is not known now: merry.dotyou.cloud publishes no signing key.')
    expect((await seenAt(made.frodo)).may.close).toBe(false)
  })

  it('is not done while somebody on it cannot be sent to: they would go on thinking that they can withdraw', async () => {
    const made = await signedByAll()
    const [sams, merrys] = made.frodo.connections
    const { drive } = sams
    delete sams.drive
    expect(await why(closeAt(made.frodo))).toBe("Not closed. sam.dotyou.cloud can't be reached now. Try again later.")
    merrys.refusal = { status: 502, title: 'Bad gateway' }
    expect(await why(closeAt(made.frodo))).toBe("Not closed. sam.dotyou.cloud, merry.dotyou.cloud can't be reached now. Try again later.")
    expect((await seenAt(made.frodo)).closed, 'nothing was stored').toBeUndefined()

    sams.drive = drive
    delete merrys.refusal
    await closeAt(made.frodo)
    expect((await seenAt(made.frodo)).is).toBe('in effect')
  })

  it('is not done with a key that the organizer does not publish any more', async () => {
    const made = await signedByAll()
    const refused = await close(made, async () => (made.frodo.signingKeys[identity] = (await signerWithANewKey(identity)).publicKeyJwk))
    expect(refused.message).toBe('Your identity has another signing key now. Sign out and in again.')
  })
})

describe('closing, when the connection drops', () => {
  it('at any step before it is stored leaves the contract open, and it can be closed then', async () => {
    const made = await signedByAll()
    const read = await openedAt(made.frodo)
    made.frodo.asked.length = 0
    // Each request of it in turn is the one that is not answered, until there is none that is not
    let steps = 0
    for (; ; steps++) {
      let count = 0
      made.frodo.here()
      droppingAt(made.frodo, (asked) => !isChange(asked) && count++ === steps, false)
      const failed = await closeContract(identity, read.contract, read.opened, made.frodo.signer).catch((e) => e)
      if (!(failed instanceof Error)) break
      expect(contractsIn(made.frodo)[0].versionTag, `step ${steps}`).toBe(read.contract.versionTag)
    }

    expect(steps).toBeGreaterThan(8)
    expect((await seenAt(made.frodo)).is).toBe('in effect')
  })

  it.each([true, false])('as it is stored is not known to be closed, and the next reading says whether it was: %s', async (isDone) => {
    const made = await signedByAll()
    const { contract, opened } = await openedAt(made.frodo)
    droppingAt(made.frodo, isChange, isDone)

    const failed = await closeContract(identity, contract, opened, made.frodo.signer).catch((e) => e)

    expect(failed).toBeInstanceOf(NotKnown)
    expect(failed.message).toBe("It isn't known whether it was closed.")
    expect((await seenAt(made.frodo)).is).toBe(isDone ? 'in effect' : 'waiting for you')
  })

  // Closing changes the envelope alone: what is there with the same content may have been sent again from another tab
  it.each([true, false])('and is looked up at once is closed only when the closure is there: %s', async (isDone) => {
    const made = await signedByAll()
    const { contract, opened } = await openedAt(made.frodo)
    let isFirst = true
    vi.stubGlobal('fetch', async (...given: Parameters<typeof made.frodo.fetch>) => {
      const request = new Request(...given)
      if (!isChange(`${request.method} `) || !isFirst) return made.frodo.fetch(request)
      isFirst = false
      if (isDone) await made.frodo.fetch(request)
      else await changeContract(made.frodo.client, contract, {}, { recipients: [], sendTo: {} })
      throw new TypeError('fetch failed')
    })

    const work = closeContract(identity, contract, opened, made.frodo.signer)

    if (isDone) await work
    else await expect(work).rejects.toThrow()
  })
})

describe('a closure that is not to be believed', () => {
  // Whoever it is that signs it, everybody's key is believed
  const believing = (signed: SignedEnvelope): CurrentKeyOf => async (who) => jwkOf([...signed.Signatures, ...signed.NotariusPublicus].find((one) => one.Identity === who)!.PublicKeyJwkBase64Url)
  const closing = async (signed: SignedEnvelope, by: Side['signer']) => closeEnvelope(signed, by, believing(signed))
  // Frodo's app is not his own: it sends what this makes of the envelope
  const swap = async ({ frodo, asked }: Made, make: (envelope: SignedEnvelope) => Promise<SignedEnvelope>) => {
    const { contract, opened } = await openedAt(frodo)
    const others = Object.keys(asked)
    const sendTo = Object.fromEntries(others.map((who) => [who, asked[who].drive.publicKeyJwk]))
    await changeContract(frodo.client, contract, { envelope: await make(opened.envelope!) }, { recipients: others, sendTo })
    deliver(contractsIn(frodo)[0], asked)
  }
  const madeUp = async (signed: SignedEnvelope, who: string) => signEnvelope(signed.Signatures.some((one) => one.Identity === who) ? withoutSignatureOf(signed, who) : signed, await signerWithANewKey(who))

  const cases: [string, string, (envelope: SignedEnvelope, made: Made) => Promise<SignedEnvelope>][] = [
    ['by somebody else than the organizer', 'It was closed by merry.dotyou.cloud, who is not its organizer.', async (signed, { asked }) => closing(signed, asked[merry].signer)],
    ['twice', 'It was closed more than once.', async (signed, { frodo }) => closing(await closing(signed, frodo.signer), frodo.signer)],
    ['in a role', 'frodo.dotyou.cloud closed it as “witness”, which this app does not know.', async (signed, { frodo }) => closing(signed, { ...frodo.signer, role: 'witness' })],
    ['before everybody had signed', 'It was closed before everybody had signed.', async (signed, { frodo }) => closing(withoutSignatureOf(signed, merry), frodo.signer)],
    [
      'over something else',
      'The closure of frodo.dotyou.cloud does not cover this envelope and what was signed before it',
      async (signed, { frodo, asked }) => {
        const { NotariusPublicus: closures } = await closing(withoutSignatureOf(signed, merry), frodo.signer)
        return { ...(await signEnvelope(withoutSignatureOf(signed, merry), asked[merry].signer)), NotariusPublicus: closures }
      },
    ],
    ['over a signature of the organizer with another key', 'It was closed over a signature of frodo.dotyou.cloud with another key, which does not count.', async (signed, { frodo }) => closing(await madeUp(signed, identity), frodo.signer)],
    ['over a signature that was made up in the name of the reader', 'It was closed over a signature in your name that is not yours.', async (signed, { frodo }) => closing(await madeUp(signed, sam), frodo.signer)],
  ]

  it.each(cases)('makes it a broken contract, and who signed it sees what they signed, not in effect: closed %s', async (_, line, make) => {
    const made = await signedByAll()
    await swap(made, (envelope) => make(envelope, made))
    made.sams.here()
    const rejected = vi.fn()

    const { contracts, answers } = await readList(made.sams.client)
    await contractChecks(sam, { checked: () => {}, rejected, notRejected: rejected }).checkAll({ contracts, answers })

    expect(rejected).not.toHaveBeenCalled()
    const seen = await seenAt(made.sams)
    expect(seen).toMatchObject({ is: 'kept', closed: undefined, opened: { known: { organizerDid: 'changed' } }, may: { withdraw: true } })
    // To who has no answer of their own it is a broken one too, but for a signature in their name: that is for their key to say
    const without = await openContract(contracts[0], contractReader(made.sams.client, contracts[0]), sam)
    const isBroken = !line.includes('in your name')
    expect([without.fails, without.notTrusted]).toEqual(isBroken ? ['broken', line] : [undefined, undefined])
  })

  it('is not known to put it in effect for who never signed it, by a signature that was made up in their name: it is not rejected', async () => {
    const made = await aContract(three)
    await swap(made, async (signed) => closing(await madeUp(await madeUp(signed, sam), merry), made.frodo.signer))
    made.sams.here()

    await contractChecks(sam, { checked: () => {}, rejected: () => expect.unreachable(), notRejected: () => expect.unreachable() }).checkAll(await readList(made.sams.client))

    const seen = await seenAt(made.sams)
    expect(effectInWords(identity, sam, seen)).toBe('Not known to be in effect: the signatures of sam.dotyou.cloud, merry.dotyou.cloud are with keys they do not publish now')
    expect(seen).toMatchObject({ is: 'waiting for others', youSigned: false, may: { withdraw: false } })
  })

  it('is rejected with its documents by who never signed it, when the closing itself is broken', async () => {
    const made = await aContract(three)
    await swap(made, async (signed) => closing(await closing(signed, made.frodo.signer), made.frodo.signer))
    made.sams.here()

    await contractChecks(sam, { checked: () => {}, rejected: () => {}, notRejected: () => expect.unreachable() }).checkAll(await readList(made.sams.client))

    expect([contractsIn(made.sams).length, documentsIn(made.sams).length]).toEqual([0, 0])
    expect(await listAnswers(made.sams.client)).toMatchObject([{ answer: 'rejected', rejected: { reason: 'broken' } }])
  })

  it.each<[string, string[], string]>([
    ['a third person', [merry], 'the signature of merry.dotyou.cloud is with a key they do not publish now'],
    ['two others', [merry, pippin], 'the signatures of merry.dotyou.cloud, pippin.dotyou.cloud are with keys they do not publish now'],
  ])('is not known to put it in effect over a signature that was made up in the name of %s: it stays that, and nothing is removed, by its organizer neither', async (_, who, line) => {
    const made = await signedByAll([...three, pippin])
    await swap(made, async (signed) => {
      let now = signed
      for (const name of who) now = await madeUp(now, name)
      return closing(now, made.frodo.signer)
    })
    made.sams.here()

    await contractChecks(sam, { checked: () => {}, rejected: () => expect.unreachable(), notRejected: () => expect.unreachable() }).checkAll(await readList(made.sams.client))

    made.sams.takenBack(contractsIn(made.frodo)[0])
    expect(contractsIn(made.sams), 'it is his own').toHaveLength(1)
    const seen = await seenAt(made.sams)
    expect(seen).toMatchObject({ is: 'waiting for others', opened: { notTrusted: undefined }, may: { withdraw: false } })
    expect(effectInWords(identity, sam, seen)).toBe(`Not known to be in effect: ${line}`)
    expect((await seenAt(made.asked[merry])).is, 'she has what she signed').toBe('kept')
  })

  it('is one that its organizer did not make, by their key: that is not known to be in effect, and asked again', async () => {
    const made = await signedByAll()
    await swap(made, async (signed) => {
      const signer = await signerWithANewKey(identity)
      return closing(await signEnvelope(withoutSignatureOf(signed, identity), signer), signer)
    })

    expect(await seenAt(made.sams)).toMatchObject({ is: 'waiting for others', closed: { is: 'another key' } })
  })

  it('is to be believed also while what the reader signed cannot be read: the signature in their name is with their key', async () => {
    const made = await closed()
    answersIn(made.sams)[0].content = btoa('damaged')

    expect((await seenAt(made.sams)).is).toBe('in effect')
  })
})

describe('a contract that its organizer alone signs', () => {
  it('is signed and closed at once as it is stored', async () => {
    const { frodo } = await aContract()
    await sendFrom(frodo, {}, { title: 'A note to self', signers: [identity] })

    expect(await seenAt(frodo)).toMatchObject({ is: 'in effect', youSigned: true, may: { withdraw: false, cancel: false }, contract: { title: 'A note to self' } })
  })

  it('is not when the organizer does not sign it, or somebody else does too', async () => {
    const { frodo } = await aContract()
    expect((await seenAt(frodo)).closed).toBeUndefined()
    const { frodo: other } = await aContract([sam], false)
    expect((await seenAt(other)).closed).toBeUndefined()
  })
})
