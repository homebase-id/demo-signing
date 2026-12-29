import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createEnvelope, signEnvelope, type NewEnvelope, type SignedEnvelope } from '../envelope'
import { signerWithANewKey } from '../envelope/testSupport'
import type { Answer, Reason } from '../files/answerFile'
import { contractFileType } from '../files/contractFile'
import { changeContract, contractReader, findDocuments, readList, storeAnswer } from '../files/drive'
import { NotDone, NotTheDocument } from '../files/refusal'
import { answersIn, contractsIn, documentsIn, identity, listAnswers, listContracts, merry, sam } from '../files/testSupport'
import { declineContract, signContract } from './answerContract'
import { contractChecks, type On } from './checkContracts'
import { knowing, openContract, wholeFile, withDocuments, type OpenedContract } from './openContract'
import { forgetRejection, mustGo, rejectContract, rejectionsOf } from './rejectContract'
import { standingOf } from './standing'
import { aContract, deliver, openedAt, sendFrom, sign, takeInAt, type Side } from './testSupport'

// Frodo sends a contract that must not be signed, and Sam's app finds out. The files are those the identities hold

type Made = Awaited<ReturnType<typeof aContract>>

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

// Frodo puts another envelope in the contract that Sam has
async function swap({ frodo, asked }: Made, attack: (envelope: SignedEnvelope) => Promise<SignedEnvelope>) {
  const { contract, opened } = await openedAt(frodo)
  const others = contract.signers.filter((signer) => signer !== identity)
  const sendTo = Object.fromEntries(others.map((who) => [who, asked[who].drive.publicKeyJwk]))
  await changeContract(frodo.client, contract, { envelope: await attack(opened.envelope!) }, { recipients: others, sendTo })
  deliver(contractsIn(frodo)[0], asked)
}
// The same contract with something of its envelope another, signed by Frodo
const madeAnew = (made: Made, change: Partial<NewEnvelope>, info: object = {}) =>
  swap(made, async ({ Envelope: { Contents: contents, Signers: signers, AdditionalInfo: old } }) =>
    signEnvelope(createEnvelope({ type: 'contract', contents, signers, additionalInfo: { ...old, ...info }, ...change }), made.frodo.signer),
  )
// What is stored for one is JSON, and no envelope
const broken = (made: Made) => swap(made, async () => ({ Signatures: [] }) as unknown as SignedEnvelope)
const forged = (made: Made) => swap(made, async (envelope) => signEnvelope(envelope, await signerWithANewKey(merry)))

// As the page does it with each reading of the list
const checksOf = (at: Side, on: Partial<On> = {}) => {
  const checks = contractChecks(at.name, { checked: () => {}, rejected: () => {}, ...on })
  return async () => {
    at.here()
    await checks(await readList(at.client))
  }
}
const checkAt = (at: Side) => checksOf(at)()
const linesAt = async (at: Side): Promise<Answer[]> => {
  at.here()
  const { contracts, answers } = await readList(at.client)
  return rejectionsOf(at.name, contracts, answers)
}
const three = [identity, sam, merry]

describe('a contract that fails a check', () => {
  const stored = (made: Made) => contractsIn(made.sams)[0]
  const attacks: [Reason, string, (made: Made) => Promise<unknown> | void][] = [
    ['not shown', 'a term that the app does not show', (made) => madeAnew(made, {}, { penalty: 'Sam pays a million.' })],
    ['not shown', 'a signature as a witness', (made) => swap(made, async (envelope) => signEnvelope(envelope, { ...made.asked[merry].signer, role: 'witness' }))],
    ['no contract', 'a power of attorney', (made) => madeAnew(made, { type: 'power of attorney' })],
    ['broken', 'an envelope that is none', broken],
    ['too large', 'an envelope of 200 kB', (made) => void stored(made).payloads.set('envelope', new Uint8Array(200_000))],
    ['too large', 'a title longer than anybody can give', (made) => madeAnew(made, {}, { title: 'a'.repeat(101) })],
    ['another organizer', 'one that Merry sends on as hers', (made) => void (stored(made).from = merry)],
    ['not a signer', 'one that Sam is not to sign', (made) => madeAnew(made, { signers: [identity, merry] })],
    ['signature', 'Merry’s signature with a key that is not hers', forged],
    ['signature', 'a signature over something else', (made) => swap(made, async (envelope) => ({ ...envelope, Envelope: { ...envelope.Envelope, TimeStamp: '2026-01-01T00:00:00Z' } }))],
  ]

  it.each(attacks)('is rejected and removed with its documents, and one line of it stays: %s, by %s', async (reason, _, attack) => {
    const made = await aContract(three)
    await attack(made)

    await checkAt(made.sams)

    expect(contractsIn(made.sams)).toEqual([])
    // Nobody but who sent a contract has documents of it there: Merry sent none
    expect(documentsIn(made.sams)).toHaveLength(reason === 'another organizer' ? 1 : 0)
    expect(await linesAt(made.sams)).toMatchObject([{ from: sam, answer: 'rejected', rejected: { reason, title: 'A contract with Sam' } }])
  })

  it('takes its documents along, and those of no other contract', async () => {
    const made = await aContract(three)
    await broken(made)
    await sendFrom(made.frodo, made.asked, { title: 'A good one', signers: three })
    const [, good] = documentsIn(made.sams)

    await checkAt(made.sams)

    expect(documentsIn(made.sams)).toEqual([good])
    expect((await listContracts(made.sams.client)).map((one) => one.title)).toEqual(['A good one'])
  })

  it('is told to its organizer, with the reason and no notification: on the contract, and in the list', async () => {
    const made = await aContract(three)
    await forged(made)
    await checkAt(made.sams)

    const [answer] = answersIn(made.sams)
    expect(answer.transitOptions).toMatchObject({ recipients: [identity] })
    expect(answer.transitOptions?.useAppNotification).toBeFalsy()
    expect(answer.sentInTheClear).not.toMatch(/reject|signature/)
    made.frodo.receive(answer)
    expect((await takeInAt(made.frodo)).size, 'it is no signature to take in').toBe(0)
    const { opened } = await openedAt(made.frodo)
    const standing = standingOf(opened.known, identity, await listAnswers(made.frodo.client))
    expect(standing.rejected).toEqual([{ identity: sam, reason: 'signature' }])
  })

  it('goes, and its line stays, when the organizer cannot be told', async () => {
    const made = await aContract(three)
    await forged(made)
    delete made.sams.connections[0].drive

    await checkAt(made.sams)

    expect(contractsIn(made.sams)).toEqual([])
    expect(answersIn(made.sams)[0].transitOptions?.recipients ?? []).toEqual([])
    expect(await linesAt(made.sams)).toHaveLength(1)
  })

  it('that is sent again is rejected again, without a second line; the line can be taken away', async () => {
    const made = await aContract(three)
    await forged(made)
    await checkAt(made.sams)
    deliver(contractsIn(made.frodo)[0], { ...made.asked })
    expect(contractsIn(made.sams), 'it is there again').toHaveLength(1)

    await checkAt(made.sams)

    expect(contractsIn(made.sams)).toEqual([])
    expect(answersIn(made.sams)).toHaveLength(1)
    const [line] = await linesAt(made.sams)
    await forgetRejection(sam, line)
    expect(answersIn(made.sams)).toEqual([])
  })

  // Its documents were sent once, and are gone: to be signed it has to be a new one
  it('is listed when a good version of it comes after that, and its line goes', async () => {
    const made = await aContract(three)
    const good = structuredClone(contractsIn(made.frodo)[0])
    await forged(made)
    await checkAt(made.sams)
    deliver(good, made.asked)

    await checkAt(made.sams)

    const { opened } = await openedAt(made.sams)
    expect(await linesAt(made.sams)).toEqual([])
    expect(standingOf(opened.known, sam, await listAnswers(made.sams.client))).toMatchObject({ is: 'waiting for you', may: { sign: false, decline: true } })
  })

  it('is never one of the reader’s own', async () => {
    const made = await aContract(three)
    await forged(made)

    await checkAt(made.frodo)

    expect(contractsIn(made.frodo)).toHaveLength(1)
    expect(answersIn(made.frodo)).toEqual([])
    const { contract, opened } = await openedAt(made.frodo)
    expect(opened.fails).toBe('signature')
    expect(mustGo(contract, opened, identity, [])).toBeUndefined()
  })

  it('is each of fifty that come at once, and the good one between them stays; an identity is asked for its key once', async () => {
    const made = await aContract(three)
    for (let i = 0; i < 50; i++) await sendFrom(made.frodo, made.asked, { title: `Bad ${i}`, signers: three })
    for (const file of contractsIn(made.sams).slice(1, 49)) file.payloads.set('envelope', new Uint8Array(200_000))
    // Two with a forged signature, so that somebody has to be asked
    const forge = await signerWithANewKey(identity)
    for (const file of contractsIn(made.frodo).slice(49)) {
      made.frodo.here()
      const contract = (await listContracts(made.frodo.client)).find((one) => one.fileId === file.fileId)!
      const opened = await openContract(contract, contractReader(made.frodo.client, contract), identity)
      const envelope = await signEnvelope({ ...opened.envelope!, Signatures: [] }, forge)
      await changeContract(made.frodo.client, contract, { envelope }, { recipients: [sam], sendTo: { [sam]: made.sams.drive.publicKeyJwk } })
      deliver(file, made.asked)
    }
    made.sams.asked.length = 0

    await checkAt(made.sams)

    expect((await listContracts(made.sams.client)).map((one) => one.title)).toEqual(['A contract with Sam'])
    expect(await linesAt(made.sams)).toHaveLength(50)
    // Once to confirm it, which holds while the page is loaded, and once for the key that is not the one that signed
    expect(made.sams.asked.filter((one) => one.endsWith('/public/keys/signing'))).toHaveLength(1)
    expect(made.sams.asked.filter((one) => one.endsWith('/public-key')), 'whether Frodo can be told').toHaveLength(1)
  }, 30_000)
})

describe('a document that is not the one the contract names', () => {
  // As the page opens it: the document is read when it is shown
  const openedWithDocuments = async ({ sams }: Made) => {
    sams.here()
    const [contract] = await listContracts(sams.client)
    const documents = await findDocuments(sams.client, contract)
    const reader = contractReader(sams.client, contract, documents)
    return { contract, reader, opened: withDocuments(await openContract(contract, reader, sam), documents) }
  }

  it('is no reason to reject it before that is opened, and is then', async () => {
    const made = await aContract(three)
    documentsIn(made.sams)[0].payloads.get('file0001')![3] ^= 1
    await checkAt(made.sams)
    expect(contractsIn(made.sams), 'the documents are not read for the list').toHaveLength(1)

    const { contract, reader, opened } = await openedWithDocuments(made)
    expect(mustGo(contract, opened, sam, [])).toBeUndefined()
    const [file] = opened.files
    await expect(wholeFile(file, reader)).rejects.toBeInstanceOf(NotTheDocument)
    const reason = mustGo(contract, knowing(opened, new Set([file.key])), sam, [])
    expect(reason).toBe('document')
    await rejectContract(sam, contract, reason!)

    expect([...contractsIn(made.sams), ...documentsIn(made.sams)]).toEqual([])
    expect(await linesAt(made.sams)).toMatchObject([{ rejected: { reason: 'document' } }])
  })

  it('is known at once when it has another length', async () => {
    const made = await aContract(three)
    documentsIn(made.sams)[0].payloads.set('file0001', new Uint8Array(16))
    const { contract, opened } = await openedWithDocuments(made)

    expect(mustGo(contract, opened, sam, [])).toBe('document')
  })
})

describe('a check that could not be made', () => {
  const failing = (at: Side, isIt: (request: Request) => boolean) => {
    const here = at.here
    at.here = () => {
      here()
      vi.stubGlobal('fetch', async (...given: Parameters<typeof at.fetch>) => {
        const request = new Request(...given)
        if (isIt(request)) throw new TypeError('fetch failed')
        return at.fetch(request)
      })
    }
    return () => void (at.here = here)
  }

  it('removes nothing while an identity is not reached: it waits, and is made with a later reading', async () => {
    const made = await aContract(three)
    await forged(made)
    const again = failing(made.sams, ({ url }) => url.includes(`${merry}/`) && url.includes('/public/keys/signing'))
    const known: OpenedContract[] = []
    const check = checksOf(made.sams, { checked: (_, opened) => known.push(opened) })

    await check()
    expect(contractsIn(made.sams)).toHaveLength(1)
    expect(known.at(-1)!.known.signatures).toEqual({ [identity]: 'theirs', [merry]: 'not checked' })
    again()
    await check()
    expect(contractsIn(made.sams)).toEqual([])
  })

  it('removes nothing while its envelope cannot be read', async () => {
    const made = await aContract(three)
    await forged(made)
    failing(made.sams, ({ url }) => url.includes('/payload/'))

    await checkAt(made.sams)

    expect(contractsIn(made.sams)).toHaveLength(1)
    expect(answersIn(made.sams)).toEqual([])
  })

  it('removes nothing while its documents are on their way', async () => {
    const made = await aContract(three)
    made.sams.files.splice(made.sams.files.indexOf(documentsIn(made.sams)[0]), 1)

    await checkAt(made.sams)

    expect(contractsIn(made.sams)).toHaveLength(1)
  })

  it('is not made a second time for a version that was checked: nothing is read, and nobody asked', async () => {
    const made = await aContract(three)
    const check = checksOf(made.sams)
    await check()
    made.sams.asked.length = 0

    await check()

    expect(made.sams.asked.filter((one) => !one.endsWith('/query-batch'))).toEqual([])
  })

  // The envelope was read when the next version of it was there already, and does not open with what the list has of it
  it('says nothing of the version that came in the meantime: that is not removed', async () => {
    const made = await aContract(three)
    made.sams.here()
    const [contract] = await listContracts(made.sams.client)
    await madeAnew(made, {}, { title: 'A better title' })
    made.sams.here()

    expect(await rejectContract(sam, contract, 'broken')).toBeUndefined()

    expect(contractsIn(made.sams)).toHaveLength(1)
    expect(answersIn(made.sams), 'and says no more that it was').toEqual([])
  })
})

describe('a contract the reader has signed', () => {
  it('stays, with why it is not to be trusted, whatever its organizer makes of it later', async () => {
    const made = await aContract(three)
    await sign(made.sams)
    await madeAnew(made, {}, { penalty: 'Sam pays a million.' })

    await checkAt(made.sams)

    const { contract, opened } = await openedAt(made.sams)
    const answers = await listAnswers(made.sams.client)
    expect(opened.notTrusted).toContain('Whoever signs it also signs what it says under “penalty”')
    expect(mustGo(contract, opened, sam, answers)).toBeUndefined()
    expect(standingOf(opened.known, sam, answers).may).toMatchObject({ sign: false, decline: false })
    expect(documentsIn(made.sams)).toHaveLength(1)
    expect(answers.map((one) => one.answer)).toEqual(['signed'])
  })

  it('stays also when the list was read before they signed it, in another tab', async () => {
    const made = await aContract(three)
    const signing = await openedAt(made.sams)
    await forged(made)
    made.sams.here()
    const before = await readList(made.sams.client)
    await storeAnswer(made.sams.client, signing.contract, { answer: 'signed', envelope: signing.opened.envelope!.Envelope, signature: signing.opened.envelope!.Signatures[0] }, made.frodo.drive.publicKeyJwk)

    await contractChecks(sam, { checked: () => {}, rejected: () => expect.unreachable() })(before)

    expect(contractsIn(made.sams)).toHaveLength(1)
    expect(answersIn(made.sams)).toHaveLength(1)
  })

  it('stays also when they signed it while the rejection was on its way: that is taken back', async () => {
    const made = await aContract(three)
    const { contract, opened } = await openedAt(made.sams)
    await forged(made)
    made.sams.here()
    const [bad] = await listContracts(made.sams.client)

    const line = await rejectContract(sam, bad, 'signature', async () => {
      await storeAnswer(made.sams.client, contract, { answer: 'signed', envelope: opened.envelope!.Envelope, signature: opened.envelope!.Signatures[0] }, made.frodo.drive.publicKeyJwk)
      return {}
    })

    expect(line).toBeUndefined()
    expect(contractsIn(made.sams)).toHaveLength(1)
    expect((await listAnswers(made.sams.client)).map((one) => one.answer)).toEqual(['signed'])
  })

  it('is one that is there: nothing is signed of one that was rejected while it was open', async () => {
    const made = await aContract(three)
    const { contract, opened } = await openedAt(made.sams)
    await forged(made)
    await checkAt(made.sams)

    await expect(signContract(sam, contract, opened, made.sams.signer)).rejects.toThrow()
    await expect(declineContract(sam, contract, ''), 'which reads no documents').rejects.toBeInstanceOf(NotDone)

    expect((await listAnswers(made.sams.client)).map((one) => one.answer)).toEqual(['rejected'])
  })
})

describe('a rejection that stops halfway, or runs twice', () => {
  const refusingDeletes = ({ sams }: Made) => {
    sams.here()
    vi.stubGlobal('fetch', (...given: Parameters<typeof sams.fetch>) => {
      const request = new Request(...given)
      return request.url.endsWith('/hard-delete') ? Promise.reject(new TypeError('fetch failed')) : sams.fetch(request)
    })
  }

  it('leaves the contract, and no line yet, when it stops between the answer and the delete; the next reading ends it, with one line', async () => {
    const made = await aContract(three)
    await forged(made)
    made.sams.here()
    const list = await readList(made.sams.client)
    const check = contractChecks(sam, { checked: () => {}, rejected: () => {} })
    refusingDeletes(made)

    await check(list)
    expect([answersIn(made.sams).length, contractsIn(made.sams).length]).toEqual([1, 1])
    expect(await linesAt(made.sams)).toEqual([])
    // The page was loaded again, or not
    for (const next of [check, contractChecks(sam, { checked: () => {}, rejected: () => {} })]) {
      made.sams.here()
      await next(await readList(made.sams.client))
    }

    expect(contractsIn(made.sams)).toEqual([])
    expect(answersIn(made.sams)).toHaveLength(1)
    expect(await linesAt(made.sams)).toHaveLength(1)
  })

  it('leaves the contract to be found again when it stops between its documents and itself', async () => {
    const made = await aContract(three)
    await forged(made)
    made.sams.here()
    const list = await readList(made.sams.client)
    let deletes = 0
    vi.stubGlobal('fetch', (...given: Parameters<typeof made.sams.fetch>) => {
      const request = new Request(...given)
      return request.url.endsWith('/hard-delete') && ++deletes === 2 ? Promise.reject(new TypeError('fetch failed')) : made.sams.fetch(request)
    })

    await contractChecks(sam, { checked: () => {}, rejected: () => {} })(list)

    expect(made.sams.files.map((file) => file.appData.fileType)).toContain(contractFileType)
    expect(documentsIn(made.sams)).toEqual([])
  })

  it('is one line when two tabs do it at once, and neither fails', async () => {
    const made = await aContract(three)
    await forged(made)
    made.sams.here()
    // Each tab has a turn of its own
    vi.resetModules()
    const tabs = [contractChecks, (await import('./checkContracts')).contractChecks]
    const list = await readList(made.sams.client)
    const rejected: Answer[] = []

    await Promise.all(tabs.map((checks) => checks(sam, { checked: () => {}, rejected: (_, line) => rejected.push(line) })(list)))

    expect(contractsIn(made.sams)).toEqual([])
    expect(rejected).toHaveLength(2)
    expect(await linesAt(made.sams)).toHaveLength(1)
    expect(console.error).not.toHaveBeenCalledWith(expect.stringContaining('was not checked, or not removed'), expect.anything())
  })
})
