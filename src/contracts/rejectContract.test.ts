import { openClientLockedKeyHeader, patchFile } from '@homebase-id/js-lib/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createEnvelope, signEnvelope, type NewEnvelope, type SignedEnvelope } from '../envelope'
import { signerWithANewKey } from '../envelope/testSupport'
import type { Answer, Reason } from '../files/answerFile'
import { contractFileType, type Contract } from '../files/contractFile'
import { changeContract, contractReader, drive, findDocuments, readList, storeAnswer } from '../files/drive'
import { ownFile } from '../files/ownFile'
import { NotDone, NotTheDocument } from '../files/refusal'
import { answersIn, contractsIn, documentsIn, identity, listAnswers, listContracts, merry, sam } from '../files/testSupport'
import { declineContract, signContract } from './answerContract'
import { contractChecks, type On } from './checkContracts'
import { knowing, openContract, wholeFile, withDocuments, type OpenedContract } from './openContract'
import { forgetRejection, mustGo, rejectContract, rejectedBefore, rejectionsOf } from './rejectContract'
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
const broken = (made: Made) => swap(made, async () => ({ Signatures: [], NotariusPublicus: [] }) as unknown as SignedEnvelope)
// Frodo changes the content of it, which nobody signs
const plainContent = { title: 'A contract with Sam', message: '', signers: [identity, sam, merry], signed: [], files: [{ key: 'file0001', name: 'annex.txt', size: 1, type: '' }] }
async function sendContent({ frodo, asked }: Made, content: string) {
  frodo.here()
  const [contract] = await listContracts(frodo.client)
  const keyHeader = await openClientLockedKeyHeader(contract.header.sharedSecretEncryptedKeyHeader!, { driveKey: frodo.driveKey })
  const metadata = { ...ownFile({ fileType: contractFileType, uniqueId: contract.uniqueId, content }), versionTag: contract.versionTag }
  const instructions = { file: { fileId: contract.fileId, targetDrive: drive }, versionTag: contract.versionTag, locale: 'local' as const, recipients: [sam] }
  await patchFile(frodo.client, keyHeader, instructions, metadata, [], undefined, undefined, undefined, { sealToRecipients: { [sam]: asked[sam].drive.publicKeyJwk } })
  deliver(contractsIn(frodo)[0], asked)
}
// Merry signs, and something of her signature is another
const forged = (made: Made) =>
  swap(made, async (envelope) => {
    const signed = await signEnvelope(envelope, made.asked[merry].signer)
    return { ...signed, Signatures: signed.Signatures.map((one) => (one.Identity === merry ? { ...one, TimeStamp: '2026-01-01T00:00:00Z' } : one)) }
  })

const outsider = async (envelope: SignedEnvelope) => {
  const { Signatures: [one] } = await signEnvelope({ ...envelope, Envelope: { ...envelope.Envelope, Signers: [merry] }, Signatures: [] }, await signerWithANewKey(merry))
  return { ...envelope, Signatures: [...envelope.Signatures, one] }
}

const silent: On = { checked: () => {}, rejected: () => {}, notRejected: () => {} }
const refusingDeletes = ({ sams }: Made) => {
  sams.here()
  vi.stubGlobal('fetch', (...given: Parameters<typeof sams.fetch>) => {
    const request = new Request(...given)
    return request.url.endsWith('/hard-delete') ? Promise.reject(new TypeError('fetch failed')) : sams.fetch(request)
  })
}
// Something happens while the first answer that is stored is on its way
const whileAnswering = ({ sams }: Made, happens: () => Promise<unknown>) => {
  let isFirst = true
  vi.stubGlobal('fetch', async (...given: Parameters<typeof sams.fetch>) => {
    const request = new Request(...given)
    if (request.method === 'POST' && request.url.endsWith('/files') && isFirst) {
      isFirst = false
      await happens()
    }
    return sams.fetch(request)
  })
}
// As the page does it with each reading of the list
const checksOf = (at: Side, on: Partial<On> = {}) => {
  const { checkAll } = contractChecks(at.name, { ...silent, ...on })
  return async () => {
    at.here()
    await checkAll(await readList(at.client))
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
    ['broken', 'a content that is none', (made) => sendContent(made, 'not JSON')],
    ['broken', 'a content that does not open', (made) => void (stored(made).content = btoa('not what was encrypted'))],
    ['too large', 'a content of more than anybody can send', (made) => sendContent(made, JSON.stringify({ ...plainContent, message: 'a'.repeat(1001) }))],
    ['broken', 'two documents of one name', (made) => swap(made, async ({ Envelope: { Contents: [one], ...old } }) => signEnvelope({ Envelope: { ...old, Contents: [one, one] }, Signatures: [], NotariusPublicus: [] }, made.frodo.signer))],
    ['broken', 'the envelope of another contract', (made) => madeAnew(made, {}, { contractId: crypto.randomUUID() })],
    ['not shown', 'a title with a character that cannot be seen', (made) => madeAnew(made, {}, { title: 'A lease\u3164' })],
    ['not a signer', 'one that Sam is not to sign', (made) => madeAnew(made, { signers: [identity, merry] })],
    ['signature', 'Merry’s signature that does not hold', forged],
    ['signature', 'a signature of somebody who does not sign it', (made) => madeAnew(made, { signers: [identity, sam] }).then(() => swap(made, outsider))],
    ['signature', 'a signature over something else', (made) => swap(made, async (envelope) => ({ ...envelope, Envelope: { ...envelope.Envelope, TimeStamp: '2026-01-01T00:00:00Z' } }))],
  ]

  it.each(attacks)('is rejected and removed with its documents, and one line of it stays: %s, by %s', async (reason, _, attack) => {
    const made = await aContract(three)
    await attack(made)
    const known = !(await listContracts((made.sams.here(), made.sams.client)))[0].unreadable

    await checkAt(made.sams)

    expect(contractsIn(made.sams)).toEqual([])
    // Nobody but who sent a contract has documents of it there: Merry sent none
    expect(documentsIn(made.sams)).toHaveLength(reason === 'another organizer' ? 1 : 0)
    expect(await linesAt(made.sams)).toMatchObject([{ from: sam, answer: 'rejected', rejected: { reason, title: known ? 'A contract with Sam' : 'A contract that cannot be shown' } }])
  })

  it('is not one whose key does not open here, which can be the fault of this browser: nothing of it is removed or told', async () => {
    const made = await aContract(three)
    const contract = stored(made)
    const { keyHeader } = contract
    contract.keyHeader = { ...keyHeader, encryptedAesKey: btoa('no key') }

    await checkAt(made.sams)

    expect([contractsIn(made.sams), documentsIn(made.sams), answersIn(made.sams)].map((files) => files.length)).toEqual([1, 1, 0])
    const [locked] = await listContracts(made.sams.client)
    await expect(rejectContract(sam, locked, 'broken')).rejects.toBeInstanceOf(NotDone)
    expect(answersIn(made.sams)).toEqual([])

    contract.keyHeader = keyHeader
    await checkAt(made.sams)
    expect((await listContracts(made.sams.client)).map((one) => one.title)).toEqual(['A contract with Sam'])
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

    const { contract, opened } = await openedAt(made.sams)
    expect(await linesAt(made.sams)).toEqual([])
    const answers = await listAnswers(made.sams.client)
    expect(standingOf(opened.known, sam, answers)).toMatchObject({ is: 'waiting for you', may: { sign: false, decline: true } })
    expect(rejectedBefore(sam, contract, answers), 'which is why it has no documents').toBeDefined()
    expect(rejectedBefore(identity, contract, answers)).toBeUndefined()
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
    // Two with a signature that does not hold
    for (const file of contractsIn(made.frodo).slice(49)) {
      made.frodo.here()
      const contract = (await listContracts(made.frodo.client)).find((one) => one.fileId === file.fileId)!
      const opened = await openContract(contract, contractReader(made.frodo.client, contract), identity)
      const [one] = opened.envelope!.Signatures
      const envelope = { ...opened.envelope!, Signatures: [{ ...one, TimeStamp: '2026-01-01T00:00:00Z' }] }
      await changeContract(made.frodo.client, contract, { envelope }, { recipients: [sam], sendTo: { [sam]: made.sams.drive.publicKeyJwk } })
      deliver(file, made.asked)
    }
    made.sams.asked.length = 0

    await checkAt(made.sams)

    expect((await listContracts(made.sams.client)).map((one) => one.title)).toEqual(['A contract with Sam'])
    expect(await linesAt(made.sams)).toHaveLength(50)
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

  it('is known of it from then on: when it could not be rejected at once, the next reading of the list does it', async () => {
    const made = await aContract(three)
    documentsIn(made.sams)[0].payloads.get('file0001')![3] ^= 1
    const { contract, opened } = await openedWithDocuments(made)
    const [known, why, gone]: [OpenedContract[], unknown[], Contract[]] = [[], [], []]
    const checks = contractChecks(sam, { checked: (_, now) => known.push(now), notRejected: (_, e) => why.push(e), rejected: (one) => gone.push(one) })
    refusingDeletes(made)

    await checks.fails(contract, knowing(opened, new Set([opened.files[0].key])))
    expect([why.length, gone.length, contractsIn(made.sams).length]).toEqual([1, 0, 1])
    expect(known.at(-1)).toMatchObject({ fails: 'document' })
    made.sams.here()
    await checks.checkAll(await readList(made.sams.client))

    expect(gone).toHaveLength(1)
    expect(await linesAt(made.sams)).toHaveLength(1)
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

  it('is not made a second time for a version that was checked: nothing is read, and only whose the signatures are is asked anew', async () => {
    const made = await aContract(three)
    const check = checksOf(made.sams)
    await check()
    made.sams.asked.length = 0

    await check()

    expect(made.sams.asked.filter((one) => !one.endsWith('/query-batch'))).toEqual(['GET /api/v2/public/keys/signing'])
  })

  // The envelope was read when the next version of it was there already, and does not open with what the list has of it
  it('says nothing of the version that came in the meantime: nothing is sent, and that is not removed', async () => {
    const made = await aContract(three)
    made.sams.here()
    const [contract] = await listContracts(made.sams.client)
    await madeAnew(made, {}, { title: 'A better title' })
    made.sams.here()
    made.sams.asked.length = 0

    expect(await rejectContract(sam, contract, 'broken')).toBeUndefined()

    expect(contractsIn(made.sams)).toHaveLength(1)
    expect(made.sams.asked.filter((one) => /^(POST|PATCH) .*\/files(\/[0-9a-f-]+)?$/.test(one)), 'no answer was stored or sent').toEqual([])
  })

  it('is taken back when the next version comes while it is sent', async () => {
    const made = await aContract(three)
    await forged(made)
    made.sams.here()
    const [contract] = await listContracts(made.sams.client)
    const next = { ...contractsIn(made.frodo)[0], versionTag: 'the next one' }
    whileAnswering(made, async () => made.sams.receive(next))

    expect(await rejectContract(sam, contract, 'signature')).toBeUndefined()

    expect(contractsIn(made.sams)).toHaveLength(1)
    expect(answersIn(made.sams), 'and says no more that it was').toEqual([])
  })
})

describe('a contract the reader has signed', () => {
  it('stays as they signed it, whatever its organizer makes of it later', async () => {
    const made = await aContract(three)
    await sign(made.sams)
    await madeAnew(made, {}, { penalty: 'Sam pays a million.' })

    await checkAt(made.sams)

    const { contract, opened } = await openedAt(made.sams)
    const answers = await listAnswers(made.sams.client)
    expect(opened).toMatchObject({ known: { organizerDid: 'changed' }, notTrusted: undefined, envelope: { Envelope: { AdditionalInfo: { title: 'A contract with Sam' } } } })
    expect(opened.envelope!.Envelope.AdditionalInfo).not.toHaveProperty('penalty')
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
    await storeAnswer(made.sams.client, signing.contract, { answer: 'signed', envelope: signing.opened.envelope!, signature: signing.opened.envelope!.Signatures[0] }, made.frodo.drive.publicKeyJwk)

    await contractChecks(sam, { ...silent, rejected: () => expect.unreachable() }).checkAll(before)

    expect(contractsIn(made.sams)).toHaveLength(1)
    expect(answersIn(made.sams)).toHaveLength(1)
  })

  it('stays also when they signed it while the rejection was on its way: that is taken back', async () => {
    const made = await aContract(three)
    const { contract, opened } = await openedAt(made.sams)
    await forged(made)
    made.sams.here()
    const [bad] = await listContracts(made.sams.client)
    const envelope = opened.envelope!
    whileAnswering(made, () => storeAnswer(made.sams.client, contract, { answer: 'signed', envelope, signature: envelope.Signatures[0] }, made.frodo.drive.publicKeyJwk))

    expect(await rejectContract(sam, bad, 'signature')).toBeUndefined()

    expect(contractsIn(made.sams)).toHaveLength(1)
    expect((await listAnswers(made.sams.client)).map((one) => one.answer)).toEqual(['signed'])
  })

  it.each<[string, (made: Made) => Promise<unknown> | void]>([
    ['cannot be read', (made) => sendContent(made, 'not JSON')],
    ['does not open', (made) => void (contractsIn(made.sams)[0].content = btoa('not what was encrypted'))],
  ])('stays in the list, as they signed it, when its content %s by now', async (_, attack) => {
    const made = await aContract(three)
    await sign(made.sams)
    await attack(made)

    await checkAt(made.sams)

    const { contract, opened } = await openedAt(made.sams)
    expect(contract.unreadable).toBeDefined()
    expect(opened).toMatchObject({ title: 'A contract with Sam', known: { signers: three, signed: [identity, sam], organizerDid: 'changed' }, notTrusted: undefined })
    expect(answersIn(made.sams)).toHaveLength(1)
  })

  // Merry knows the id of a contract she is on too
  it('is not one of the same id that somebody else sends: that is rejected, and the one that was signed stays, also when it is taken away', async () => {
    const made = await aContract(three)
    await sign(made.sams)
    const [frodos] = contractsIn(made.sams)
    made.sams.receive({ ...contractsIn(made.frodo)[0], from: merry })
    expect(contractsIn(made.sams)).toHaveLength(2)

    await checkAt(made.sams)

    expect(contractsIn(made.sams)).toEqual([frodos])
    expect(await linesAt(made.sams)).toMatchObject([{ rejected: { organizer: merry, reason: 'another organizer' } }])
    made.sams.takenBack(contractsIn(made.frodo)[0])
    expect((await openedAt(made.sams)).contract).toMatchObject({ from: identity, title: 'A contract with Sam' })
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
  it('leaves the contract, and no line yet, when it stops between the answer and the delete; the next reading ends it, with one line', async () => {
    const made = await aContract(three)
    await forged(made)
    made.sams.here()
    const list = await readList(made.sams.client)
    const why: unknown[] = []
    const check = contractChecks(sam, { ...silent, notRejected: (_, e) => why.push(e) })
    refusingDeletes(made)

    await check.checkAll(list)
    expect(why, 'and that it stopped is told').toHaveLength(1)
    expect([answersIn(made.sams).length, contractsIn(made.sams).length]).toEqual([1, 1])
    expect(await linesAt(made.sams)).toEqual([])
    // The page was loaded again, or not
    for (const next of [check, contractChecks(sam, silent)]) {
      made.sams.here()
      await next.checkAll(await readList(made.sams.client))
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

    await contractChecks(sam, silent).checkAll(list)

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

    await Promise.all(tabs.map((checks) => checks(sam, { ...silent, rejected: (_, line) => rejected.push(line!), notRejected: () => expect.unreachable() }).checkAll(list)))

    expect(contractsIn(made.sams)).toEqual([])
    expect(rejected).toHaveLength(2)
    expect(await linesAt(made.sams)).toHaveLength(1)
  })
})
