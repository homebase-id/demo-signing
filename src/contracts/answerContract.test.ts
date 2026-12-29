import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { checkIntact, createEnvelope, readSignedEnvelope, signEnvelope } from '../envelope'
import { signerWithANewKey } from '../envelope/testSupport'
import { changeContract, contractReader } from '../files/drive'
import { ContractChanged, failureInWords, NotDone, NotKnown, NotTheDocument } from '../files/refusal'
import { answersIn, contractsIn, documentsIn, identity, listAnswers, sam } from '../files/testSupport'
import { declineContract, signContract } from './answerContract'
import { cancelContract } from './organizeContract'
import { standingOf } from './standing'
import { aContract, deliver, droppingAt, isUpload, openedAt, sign, takeInAt, type Side } from './testSupport'

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('a contract that is signed by somebody who was asked', () => {
  it('goes to the organizer as an answer, into the contract, and back to the signer, who then has all signatures', async () => {
    const { frodo, sams } = await aContract()
    const version = contractsIn(sams)[0].versionTag

    await sign(sams)
    expect(contractsIn(sams)[0].versionTag, 'the signer never changes the copy they were sent').toBe(version)
    frodo.receive(answersIn(sams)[0])
    const came = await takeInAt(frodo)

    expect([...came.values()]).toEqual([{ unusable: [], sent: { to: [sam], notSentTo: [] } }])
    expect(await listAnswers(frodo.client), 'the answer is deleted').toEqual([])
    sams.receive(contractsIn(frodo)[0])
    for (const at of [frodo, sams]) {
      const { contract, opened } = await openedAt(at)
      expect(contract.signed, at.name).toEqual([identity, sam])
      expect(opened.notTrusted, at.name).toBeUndefined()
      expect(opened.signers.every((signer) => signer.signedAt), at.name).toBe(true)
      expect(await checkIntact(opened.envelope!), at.name).toEqual({ intact: true, complete: true })
    }
    sams.here()
    expect(await listAnswers(sams.client), 'the signer keeps theirs').toMatchObject([{ from: sam, answer: 'signed' }])
  })

  it('can have been declined before', async () => {
    const { frodo, sams } = await aContract()
    const { contract } = await openedAt(sams)

    await declineContract(sam, contract, ' Not this year. ')
    frodo.receive(answersIn(sams)[0])
    expect((await takeInAt(frodo)).size).toBe(0)
    expect(await listAnswers(frodo.client)).toMatchObject([{ from: sam, answer: 'declined', note: 'Not this year.' }])

    await sign(sams)
    frodo.receive(answersIn(sams)[1])
    await takeInAt(frodo)
    expect((await openedAt(frodo)).contract.signed).toEqual([identity, sam])
  })

  it('signs and sends nothing when a file is not what the envelope holds', async () => {
    const { sams } = await aContract()
    documentsIn(sams)[0].payloads.get('file0001')![3] ^= 1

    await expect(sign(sams)).rejects.toThrow('The file annex.txt is not the one the contract names.')
    expect(answersIn(sams)).toEqual([])
  })

  // Frodo changes the documents while they are read, so many times: what is there then is what Sam has read last, or nothing is signed
  const changing = (made: Awaited<ReturnType<typeof aContract>>, times: number, change: Partial<Side['files'][number]> = {}) => {
    const { frodo, sams } = made
    sams.here()
    vi.stubGlobal('fetch', (...given: Parameters<typeof sams.fetch>) => {
      const request = new Request(...given)
      if (request.method === 'PATCH' && times-- > 0) sams.receive({ ...documentsIn(frodo)[0], ...change, versionTag: `another ${times}` })
      return sams.fetch(request)
    })
    return () => sams.asked.filter((asked) => asked.includes('/payload/file0001/')).length
  }

  it('has the documents read again when they were changed meanwhile, and signs them as they are then', async () => {
    const made = await aContract()
    const { contract, opened } = await openedAt(made.sams)
    const reads = changing(made, 1)

    await signContract(sam, contract, opened, made.sams.signer)

    expect(reads()).toBe(2)
    expect(answersIn(made.sams)).toHaveLength(1)
    made.sams.takenBack(documentsIn(made.frodo)[0])
    expect(documentsIn(made.sams), 'they are his own by then').toHaveLength(1)
  })

  it('signs nothing when they are changed once more, and says why', async () => {
    const made = await aContract()
    const { contract, opened } = await openedAt(made.sams)
    const reads = changing(made, 9)

    const refused = await signContract(sam, contract, opened, made.sams.signer).catch((e) => e)

    expect(failureInWords('Not signed', sam, refused)).toBe('Not signed. The contract was changed in the meantime.')
    expect(reads()).toBe(2)
    expect(answersIn(made.sams)).toEqual([])
  })

  it('signs nothing when what they were changed to is another document', async () => {
    const made = await aContract()
    const { contract, opened } = await openedAt(made.sams)
    const { payloads, descriptors } = documentsIn(made.frodo)[0]
    const document = payloads.get('file0001')!
    const reads = changing(made, 1, {
      payloads: new Map([['file0001', document.with(3, document[3] ^ 1)]]),
      descriptors: descriptors.map((one) => ({ ...one, lastModified: one.lastModified! + 1000 })),
    })

    await expect(signContract(sam, contract, opened, made.sams.signer)).rejects.toBeInstanceOf(NotTheDocument)
    expect(reads()).toBe(2)
    expect(answersIn(made.sams)).toEqual([])
  })

  it('leaves the documents to who sent them when nothing is signed: they go when they are taken back', async () => {
    const { frodo, sams } = await aContract()
    const { contract } = await openedAt(sams)
    await declineContract(sam, contract, '')

    sams.takenBack(documentsIn(frodo)[0])

    expect(documentsIn(sams)).toEqual([])
  })

  it('can be signed again when the answer was not sent the first time', async () => {
    const { sams } = await aContract()
    const { contract, opened } = await openedAt(sams)
    sams.noLongerConnected.push(identity)
    await expect(signContract(sam, contract, opened, sams.signer)).rejects.toBeInstanceOf(NotDone)
    sams.noLongerConnected.length = 0

    await signContract(sam, contract, opened, sams.signer)

    expect(await listAnswers(sams.client)).toMatchObject([{ answer: 'signed' }])
  })

  it('reads no file and signs nothing when the organizer cannot be sent to', async () => {
    const { sams } = await aContract()
    const { contract, opened } = await openedAt(sams)
    delete sams.connections[0].drive
    sams.asked.length = 0

    const refused = await signContract(sam, contract, opened, sams.signer).catch((e) => e)

    expect(refused).toBeInstanceOf(NotDone)
    expect(failureInWords('Not signed', sam, refused)).toBe('Not signed. frodo.dotyou.cloud does not have the app.')
    expect(sams.asked.some((asked) => asked.includes('/payload/'))).toBe(false)
  })

  it('is not sent to a signer who cannot be sent to: the organizer has the signature all the same', async () => {
    const { frodo, sams } = await aContract()
    await sign(sams)
    frodo.receive(answersIn(sams)[0])
    delete frodo.connections[0].drive

    expect([...(await takeInAt(frodo)).values()]).toEqual([{ unusable: [], sent: { to: [sam], notSentTo: [sam] } }])
    expect((await openedAt(frodo)).contract.signed).toEqual([identity, sam])
  })
})

describe('the signature of an organizer who did not sign when sending', () => {
  it('goes straight into the contract, and to the others', async () => {
    const { frodo, sams } = await aContract([identity, sam], false)

    expect(await sign(frodo)).toEqual({ to: [sam], notSentTo: [] })

    expect(answersIn(frodo), 'no answer is made').toEqual([])
    sams.receive(contractsIn(frodo)[0])
    const { contract, opened } = await openedAt(sams)
    expect(contract.signed).toEqual([identity])
    expect(opened.envelope).toEqual(await readSignedEnvelope(await contractReader(sams.client, contract).envelope()))
  })
})

// What is on the screen was read before: other tabs and its organizer went on
describe('a contract that is no longer what the reader was shown', () => {
  type Made = Awaited<ReturnType<typeof aContract>>
  const cases: [string, string, (made: Made) => Promise<unknown>][] = [
    [
      'cancelled',
      'Not signed. frodo.dotyou.cloud cancelled it in the meantime.',
      async ({ frodo, asked }) => {
        await cancelContract(identity, (await openedAt(frodo)).contract, 'We moved.')
        deliver(contractsIn(frodo)[0], asked)
      },
    ],
    [
      'changed to another envelope',
      'Not signed. frodo.dotyou.cloud changed it in the meantime.',
      async ({ frodo, asked, sams }) => {
        const { contract, opened } = await openedAt(frodo)
        const { Contents: contents, Signers: signers, AdditionalInfo: info } = opened.envelope!.Envelope
        const envelope = await signEnvelope(createEnvelope({ type: 'contract', contents, signers, additionalInfo: { ...info, title: 'Another' } }), frodo.signer)
        await changeContract(frodo.client, contract, { envelope }, { recipients: [sam], sendTo: { [sam]: sams.drive.publicKeyJwk } })
        deliver(contractsIn(frodo)[0], asked)
      },
    ],
    ['taken away', 'Not signed. It is not among your contracts any more.', async ({ frodo, sams }) => sams.takenBack(contractsIn(frodo)[0])],
    ['signed in another tab', 'Not signed. You have signed already.', async ({ sams }) => sign(sams)],
  ]

  it.each(cases)('is not signed when it was %s: nothing is signed or sent, and why is said', async (state, line, meanwhile) => {
    const made = await aContract()
    const { sams } = made
    const { contract, opened } = await openedAt(sams)
    await meanwhile(made)
    const answers = answersIn(sams).length
    sams.here()
    const signing = vi.fn(sams.signer.sign)

    const refused = await signContract(sam, contract, opened, { ...sams.signer, sign: signing }).catch((e) => e)

    expect(failureInWords('Not signed', sam, refused)).toBe(line)
    expect(refused instanceof ContractChanged, 'the screen shows it as it is now').toBe(state !== 'taken away')
    expect(signing).not.toHaveBeenCalled()
    expect(answersIn(sams)).toHaveLength(answers)
  })

  it('is not declined either when it was cancelled, or signed in another tab', async () => {
    const [cancelled, , , signed] = cases
    for (const [, , meanwhile] of [cancelled, signed]) {
      const made = await aContract()
      const { contract } = await openedAt(made.sams)
      await meanwhile(made)
      made.sams.here()

      await expect(declineContract(sam, contract, '')).rejects.toBeInstanceOf(ContractChanged)
    }
  })

  it('is signed when only a reminder came, or the signature of another: that is the same envelope', async () => {
    const merry = 'merry.dotyou.cloud'
    const made = await aContract([identity, sam, merry])
    const { frodo, asked, sams } = made
    const { contract, opened } = await openedAt(sams)
    await sign(asked[merry])
    frodo.receive(answersIn(asked[merry])[0])
    await takeInAt(frodo)
    deliver(contractsIn(frodo)[0], asked)
    sams.here()

    await signContract(sam, contract, opened, sams.signer)

    expect((await listAnswers(sams.client))[0].signed?.Signatures.map((one) => one.Identity), 'as it was shown').toEqual([identity, sam])
  })
})

describe('a signature with a key that the identity does not publish any more', () => {
  it.each([
    ['another', async () => (await signerWithANewKey(sam)).publicKeyJwk, 'Not signed. Your identity has another signing key now. Sign out and in again.'],
    ['none', async () => undefined, 'Not signed. Your identity publishes no signing key.'],
  ])('is not made when it publishes %s: no file is read', async (_, key, line) => {
    const { sams } = await aContract()
    const { contract, opened } = await openedAt(sams)
    const now = await key()
    if (now) sams.signingKeys[sam] = now
    else delete sams.signingKeys[sam]
    sams.asked.length = 0

    const refused = await signContract(sam, contract, opened, sams.signer).catch((e) => e)

    expect(failureInWords('Not signed', sam, refused)).toBe(line)
    expect(sams.asked.filter((asked) => asked.includes('/payload/'))).toEqual([])
    expect(answersIn(sams)).toEqual([])
  })
})

describe('an answer whose upload was not answered, when that cannot be looked up either', () => {
  it.each([
    ['signed', true],
    ['signed', false],
    ['declined', true],
  ] as const)('is not known to be %s; the next reading says whether it was: %s', async (what, isDone) => {
    const { sams } = await aContract()
    const { contract, opened } = await openedAt(sams)
    droppingAt(sams, isUpload, isDone)

    const failed = await (what === 'signed' ? signContract(sam, contract, opened, sams.signer) : declineContract(sam, contract, '')).catch((e) => e)

    expect(failed).toBeInstanceOf(NotKnown)
    expect(failureInWords('Not signed', sam, failed)).toBe(`It isn't known whether it was ${what}. It is looked up again when you are back.`)
    sams.here()
    const answers = await listAnswers(sams.client)
    expect(standingOf(contract, sam, answers).answered).toBe(isDone ? what : undefined)
  })
})

describe('what an answer keeps', () => {
  it('is the message too that lay beside the contract: it is shown when its organizer takes that away, or writes another', async () => {
    const { frodo, asked, sams } = await aContract()
    await sign(sams)
    expect((await openedAt(sams)).opened.message).toBe('Please sign before Friday.')
    frodo.here()
    const { contract } = await openedAt(frodo)
    await changeContract(frodo.client, { ...contract, message: 'You owe me.' }, {}, { recipients: [sam], sendTo: { [sam]: sams.drive.publicKeyJwk } })
    deliver(contractsIn(frodo)[0], asked)

    const now = await openedAt(sams)
    expect([now.contract.message, now.opened.message]).toEqual(['You owe me.', 'Please sign before Friday.'])
    sams.takenBack(contractsIn(frodo)[0])
    const gone = await openedAt(sams)
    expect(gone.opened).toMatchObject({ message: 'Please sign before Friday.', known: { organizerDid: 'removed' } })
  })
})
