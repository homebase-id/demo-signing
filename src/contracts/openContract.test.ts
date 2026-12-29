import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { checkIntact, contentFromBytes, createEnvelope, envelopeAsJson, signEnvelope, type NewEnvelope, type SignedEnvelope } from '../envelope'
import { closeByHand, signerWithANewKey, utf8 } from '../envelope/testSupport'
import type { Contract } from '../files/contractFile'
import type { EncryptedKeyHeader } from '@homebase-id/js-lib/core'
import type { Documents } from '../files/documentsFile'
import { changeContract, contractReader } from '../files/drive'
import type { ContractReader } from '../files/readPayload'
import { NotTheDocument } from '../files/refusal'
import {
  annex,
  blobBytes,
  contract,
  contractsIn,
  documentsIn,
  identity,
  listAnswers,
  listContracts,
  merry,
  print,
  sam,
  storedContract,
  storedLengthOf,
} from '../files/testSupport'
import { askWhoSigned, knowing, openContract, wholeFile, withDocuments, withKeys, type OpenedContract, type OpenedFile } from './openContract'
import { readyToSign } from './readyToSign'
import { mustGo } from './rejectContract'
import { takesEffect } from './signAndSend'
import { linkTo, pageOf, type Page } from '../usePage'
import { isSame, standingOf } from './standing'
import { aContract, deliver, openedAt, sign, type Side } from './testSupport'
import { whereItStands } from './whereItStands'

const deadline = '2026-12-31T22:59:59Z'

// What the list says of it, which nobody signed: none of it but the message is to be shown for the opened contract
const received = (change: Partial<Contract> = {}) =>
  storedContract({
    title: 'What the list says',
    message: 'Please sign.',
    signers: [merry],
    signed: [merry],
    files: [
      { key: 'file0001', name: 'Contract with Sam.pdf', size: 1, type: 'text/html' },
      { key: 'file0002', name: 'annex.txt', size: 1, type: 'text/plain' },
    ],
    header: { fileMetadata: {}, sharedSecretEncryptedKeyHeader: { type: 'sealed' } as unknown as EncryptedKeyHeader }, // as somebody else sent it
    ...change,
  })
const documents: Documents = {
  fileId: 'the-documents',
  versionTag: 'one',
  stored: [contract, annex].map((bytes, i) => ({ key: `file000${i + 1}`, storedLength: storedLengthOf(bytes.length) })),
  header: { fileMetadata: {}, sharedSecretEncryptedKeyHeader: undefined },
}
const readerOf = (envelope: SignedEnvelope | string): ContractReader => ({
  envelope: async () => utf8(typeof envelope === 'string' ? envelope : envelopeAsJson(envelope)),
  rangeOf: (key) => async (start, end) => (key === 'file0001' ? contract : annex).slice(start, end),
})
// The envelope of a contract of Frodo's with Sam that nobody signed, made by hand with something of it another
const madeWith = async (change: Partial<NewEnvelope> & { info?: Record<string, unknown> } = {}): Promise<SignedEnvelope> => {
  const { info, ...parts } = change
  const contents = [await contentFromBytes('Contract with Sam.pdf', contract), await contentFromBytes('annex.txt', annex)]
  const all = { title: 'A contract with Sam', deadline, organizer: identity, contractId: 'a-unique-id', takesEffect, ...info }
  const additionalInfo = Object.fromEntries(Object.entries(all).filter(([, value]) => value !== undefined)) as NewEnvelope['additionalInfo']
  return createEnvelope({ type: 'contract', contents, signers: [identity, sam], additionalInfo, ...parts })
}
const signedWith = async (change: Parameters<typeof madeWith>[0] = {}) => signEnvelope(await madeWith(change), await signerWithANewKey(identity))
// As the page opens it
const open = async (given: Contract, came: Documents | undefined, reader: ContractReader, identity: string, now?: number) =>
  withDocuments(await openContract(given, reader, identity, undefined, now), came)

describe('a contract that is opened', () => {
  it('goes by its envelope: the title, the deadline, who signs and when each signed, and the files, whatever the list says', async () => {
    const signed = await signedWith()

    const opened = await open(received(), documents, readerOf(signed), sam)

    expect(opened).toEqual({
      known: {
        uniqueId: 'a-unique-id',
        from: identity,
        signers: [identity, sam],
        signed: [identity],
        signatures: { [identity]: 'checking' },
        deadline,
        documentsMissing: false,
      },
      answer: undefined,
      message: 'Please sign.',
      dataHash: signed.Signatures[0].DataHash,
      envelope: signed,
      notTrusted: undefined,
      title: 'A contract with Sam',
      deadline,
      signers: [
        { identity, signedAt: signed.Signatures[0].TimeStamp, isTimeWrong: false, signature: 'checking' },
        { identity: sam },
      ],
      documents,
      files: [
        { key: expect.any(String), name: 'Contract with Sam.pdf', size: contract.length, content: signed.Envelope.Contents[0], stored: documents.stored[0], isAnother: false },
        { key: expect.any(String), name: 'annex.txt', size: annex.length, content: signed.Envelope.Contents[1], stored: documents.stored[1], isAnother: false },
      ],
    })
  })

  it('has the first payload for the first document of the envelope, and so on, in whatever order they are listed', async () => {
    const opened = await open(received(), { ...documents, stored: documents.stored.toReversed() }, readerOf(await signedWith()), sam)

    expect(opened.files.map(({ name, stored }) => [name, stored?.key])).toEqual([
      ['Contract with Sam.pdf', 'file0001'],
      ['annex.txt', 'file0002'],
    ])
    expect(opened.notTrusted).toBeUndefined()
  })

  it.each<[string, Documents['stored']]>([
    ['one more', [...documents.stored, { key: 'file0003', storedLength: 16 }]],
    ['one less', documents.stored.slice(1)],
    ['as many, and one under another key', [documents.stored[0], { ...documents.stored[1], key: 'file0009' }]],
  ])('fails when what came is not as many documents as it names, by their place: %s', async (_, stored) => {
    const opened = await open(received(), { ...documents, stored }, readerOf(await signedWith()), sam)

    expect(opened).toMatchObject({ fails: 'document', known: { notTrusted: expect.stringMatching(/is not the document it names/) } })
    expect(maySign(opened)).toBe(false)
  })

  it('gives what its standing goes by from the envelope, but for the cancel, which only the organizer can say', async () => {
    const cancelled = { time: '2026-12-29T12:00:00Z', message: 'We moved.' }
    const signed = await signedWith()
    const { known } = await open(received({ from: merry, cancelled }), undefined, readerOf(signed), sam)

    expect(known).toEqual({
      uniqueId: 'a-unique-id',
      from: merry,
      signers: [identity, sam],
      signed: [identity],
      signatures: { [identity]: 'checking' },
      deadline,
      cancelled,
      documentsMissing: true,
      notTrusted: 'It came from merry.dotyou.cloud, and names frodo.dotyou.cloud as its organizer.',
    })
  })

  it('is opened too while its documents are still on their way, and names them', async () => {
    const opened = await open(received(), undefined, readerOf(await signedWith()), sam)

    expect(opened).toMatchObject({ known: { documentsMissing: true }, notTrusted: undefined, title: 'A contract with Sam' })
    expect(opened.files.map(({ name, stored }) => [name, stored])).toEqual([
      ['Contract with Sam.pdf', undefined],
      ['annex.txt', undefined],
    ])
  })

  it('may have been signed by nobody yet: that is no reason not to trust it', async () => {
    const { Envelope: envelope } = await signedWith()

    const opened = await open(received(), documents, readerOf({ Envelope: envelope, Signatures: [], NotariusPublicus: [] }), sam)

    expect(opened.notTrusted).toBeUndefined()
    expect(opened.signers.map((signer) => signer.signedAt)).toEqual([undefined, undefined])
  })

  it('of the organizer is trusted when the organizer does not sign', async () => {
    const envelope = createEnvelope({
      type: 'contract',
      contents: (await signedWith()).Envelope.Contents,
      signers: [sam],
      additionalInfo: { title: 'A', organizer: identity, contractId: 'a-unique-id', takesEffect },
    })

    expect((await open(received(), documents, readerOf(envelope), identity)).notTrusted).toBeUndefined()
  })
})

describe('a contract that is not to be trusted', () => {
  it('names another organizer than the identity that sent it', async () => {
    const opened = await open(received({ from: merry }), documents, readerOf(await signedWith()), sam)

    expect(opened.notTrusted).toBe('It came from merry.dotyou.cloud, and names frodo.dotyou.cloud as its organizer.')
  })

  it('names no organizer', async () => {
    const envelope = createEnvelope({ type: 'contract', contents: (await signedWith()).Envelope.Contents, signers: [sam] })

    const opened = await open(received(), documents, readerOf(envelope), sam)

    expect(opened.notTrusted).toBe('It came from frodo.dotyou.cloud, and does not say who its organizer is.')
  })

  it.each([
    ['names others as its signers', [identity, merry]],
    ['names only the one who sent it', [identity]],
  ])('was sent to the reader, and %s', async (_, signers) => {
    const opened = await open(received(), documents, readerOf(await signedWith({ signers })), sam)

    expect(opened.notTrusted).toBe('It was sent to you, and you are not on its list of signers.')
  })

  it('was changed after it was signed: nobody is said to have signed it', async () => {
    const json = envelopeAsJson(await signedWith()).replace('"title": "A contract with Sam"', '"title": "Another contract"')

    const opened = await open(received(), documents, readerOf(json), sam)

    expect(opened.notTrusted).toBe('The signature of frodo.dotyou.cloud does not cover this envelope')
    expect(opened.signers.map((signer) => signer.signedAt)).toEqual([undefined, undefined])
    expect(opened.known).toMatchObject({ signed: [], notTrusted: opened.notTrusted })
  })

  // Frodo cancels one, and puts its signatures in another
  it.each<[string, Record<string, unknown>]>([
    ['another contract', { contractId: 'another-id' }],
    ['what is no contract', { contractId: { id: 'a-unique-id' } }],
  ])('has an envelope that belongs to %s', async (_, info) => {
    const opened = await open(received(), documents, readerOf(await signedWith({ info })), sam)

    expect(opened).toMatchObject({ fails: 'broken', notTrusted: 'What is signed with it belongs to another contract.' })
  })

  it('has the envelope of no contract; one whose id the identity spells another way is its own', async () => {
    const { Contents: contents } = (await madeWith()).Envelope
    const without = createEnvelope({ type: 'contract', contents, signers: [sam], additionalInfo: { title: 'A', organizer: identity } })
    const uniqueId = crypto.randomUUID()
    const spelled = await madeWith({ info: { contractId: uniqueId } })

    expect((await open(received(), documents, readerOf(without), sam)).fails).toBe('broken')
    expect((await open(received({ uniqueId: uniqueId.replaceAll('-', '').toUpperCase() }), documents, readerOf(spelled), sam)).notTrusted).toBeUndefined()
  })

  it('has something else for an envelope', async () => {
    const opened = await open(received(), documents, readerOf('{"not":"an envelope"}'), sam)

    expect(opened.notTrusted).toMatch(/^What came with it cannot be read as a signed envelope: /)
    expect(opened.files).toEqual([])
    expect(opened.known).toMatchObject({ signers: [], signed: [], notTrusted: opened.notTrusted })
  })

  it('is not said of one whose envelope could not be read from the identity: that fails', async () => {
    const reader = { ...readerOf(''), envelope: () => Promise.reject(new Error('Nothing for the payload envelope')) }

    await expect(open(received(), documents, reader, sam)).rejects.toThrow('Nothing for the payload envelope')
  })
})

const openedOf = async (envelope: SignedEnvelope, change?: Partial<Contract>) => open(received(change), documents, readerOf(envelope), sam)
const maySign = (opened: OpenedContract) => standingOf(opened.known, sam).may.sign

describe('an envelope that holds what is not shown', () => {
  it.each<[string, Parameters<typeof madeWith>[0], string]>([
    [
      'a term beside the title',
      { info: { penalty: 'Sam pays 1,000,000 if he leaves.' } },
      'Whoever signs it also signs what it says under “penalty”, which this app does not show.',
    ],
    ['a term whose name turns the text around it', { info: { 'pen‮alty': 1 } }, 'Whoever signs it also signs what it says under “penalty”, which this app does not show.'],
    ['a deadline that is a sentence', { info: { deadline: 'Never. Sam also gives up his garden.' } }, 'Its deadline is not a time.'],
    ['a deadline that is an object', { info: { deadline: { penalty: 1 } } }, 'Its deadline is not a time.'],
    ['a title that is no text', { info: { title: { text: 'A lease', penalty: 'All' } } }, 'Its title is not a text.'],
    ['nothing of when it takes effect', { info: { takesEffect: undefined } }, 'It does not say when it takes effect in the words that this app shows.'],
    ['other words for when it does', { info: { takesEffect: `${takesEffect} Sam may not.` } }, 'It does not say when it takes effect in the words that this app shows.'],
    ['another type', { type: 'power of attorney' }, 'What is signed with it is “power of attorney”, and no contract.'],
    ['a subtype', { subType: 'irrevocable' }, 'What is signed with it is a contract of the kind “irrevocable”, which this app does not know.'],
  ])('is not to be trusted, says which part it is, and cannot be signed: %s', async (_, change, why) => {
    const opened = await openedOf(await madeWith(change))

    expect(opened.notTrusted).toBe(why)
    expect(maySign(opened)).toBe(false)
    expect(maySign(await openedOf(await madeWith())), 'as it is without that').toBe(true)
  })

  it('is not to be trusted when it is closed: this app does not check that yet', async () => {
    const signed = await signEnvelope(await madeWith(), await signerWithANewKey(identity))
    const closed = await closeByHand(signed, 'notarius.odin.earth', signed.Signatures[0].TimeStamp)

    expect((await openedOf(closed)).notTrusted).toBe('It was closed by notarius.odin.earth, and this app cannot check that yet.')
  })
})

describe('a signature that is given in a role', () => {
  // Signed by Sam as a witness, and the organizer put it in as the signature that was asked for
  const asWitness = async () => {
    const [frodos, sams] = [await signerWithANewKey(identity), await signerWithANewKey(sam)]
    const signed = await signEnvelope(await signEnvelope(await madeWith({ signers: [identity, sam, merry] }), frodos), { ...sams, role: 'wit\u202Eness' })
    return { signed, keyOf: { [identity]: frodos.publicKeyJwk, [sam]: sams.publicKeyJwk } as Record<string, string> }
  }

  it('is not one this app understands: the contract is not to be trusted, and nobody is said to have signed with it', async () => {
    const { signed, keyOf } = await asWitness()
    const asked: string[] = []
    let opened = await open(received(), documents, readerOf(signed), merry)

    await askWhoSigned(opened, async (who) => (asked.push(who), keyOf[who]), (now) => (opened = now))

    expect(opened.notTrusted).toBe('The signature of sam.dotyou.cloud is not one this app understands: it is given as “witness”.')
    expect(asked, 'the key says nothing of what it is given as').toEqual([identity])
    const standing = standingOf(opened.known, merry)
    expect(standing.signers.map((signer) => signer.is)).toEqual(['signed', 'not signed', 'not signed'])
    expect(standing).toMatchObject({ may: { sign: false } })
  })
})

describe('the time of a signature', () => {
  const sent = Date.parse('2026-12-29T12:00:00Z')
  const minutes = 60_000

  it.each([
    ['a moment after it was sent', sent + 1000, false],
    ['by a clock that is a little behind', sent - 5 * minutes, false],
    ['before there was anything to sign', sent - 5 * minutes - 1000, true],
    ['by a clock that is a little ahead of this one', sent + 65 * minutes, false],
    ['in the future', sent + 65 * minutes + 1000, true],
  ])("is the signer's own word, and is said to be wrong when it cannot be: %s", async (_, time, isTimeWrong) => {
    const envelope = await madeWith({ time: new Date(sent) })
    const signed = await signEnvelope(envelope, { ...(await signerWithANewKey(identity)), time: new Date(time) })

    const opened = await open(received(), documents, readerOf(signed), sam, sent + 60 * minutes)

    expect(opened.signers[0]).toMatchObject({ identity, isTimeWrong })
    expect(opened.notTrusted, 'it is no reason not to trust the rest').toBeUndefined()
  })
})

describe('an envelope of more than this app lets anybody send', () => {
  const many = (count: number) => Array.from({ length: count }, (_, i) => `somebody${i}.example.com`)
  const contents = (names: string[]) => Promise.all(names.map((name) => contentFromBytes(name, annex)))

  it.each<[string, () => Promise<Parameters<typeof madeWith>[0]>, string]>([
    ['21 signers', async () => ({ signers: [identity, sam, ...many(19)] }), 'it names 21 signers, and a contract takes 20 at most'],
    ['6 documents', async () => ({ contents: await contents(many(6)) }), 'it names 6 documents, and a contract takes 5 at most'],
    ['a title of 101 characters', async () => ({ info: { title: 'a'.repeat(101) } }), 'its title is longer than 100 characters'],
    ['a name of 8,000 characters', async () => ({ contents: await contents(['a'.repeat(8000)]) }), 'the names in it are longer than a contract takes'],
  ])('is not to be trusted, nothing of it is drawn, and nobody it names is asked anything: %s', async (_, change, why) => {
    const signed = await signEnvelope(await madeWith(await change()), await signerWithANewKey(identity))
    const asked = vi.fn()

    const opened = await openedOf(signed)
    await askWhoSigned(opened, asked, asked)

    expect(opened.notTrusted).toBe(`Nobody can send this with this app: ${why}.`)
    expect(opened).toMatchObject({ signers: [], files: [], known: { signers: [], signed: [] } })
    expect(opened.envelope).toBeUndefined()
    expect(asked).not.toHaveBeenCalled()
  })

  it('is one of 20 signers and 5 documents no more', async () => {
    const opened = await openContract(received(), readerOf(await madeWith({ signers: [sam, ...many(19)], contents: await contents(many(5)) })), sam)

    expect([opened.notTrusted, opened.signers.length, opened.files.length]).toEqual([undefined, 20, 5])
  })
})

describe('whose the signatures in a contract are', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })
  afterEach(() => {
    vi.restoreAllMocks()
  })

  // Frodo signs, and somebody signs in Sam's name with a key made for it
  const signedByBoth = async () => {
    const [frodos, sams] = [await signerWithANewKey(identity), await signerWithANewKey(sam)]
    const signed = await signEnvelope(await signEnvelope(await madeWith(), frodos), sams)
    return { signed, frodos, sams, opened: await open(received(), documents, readerOf(signed), identity) }
  }
  const lineOf = ({ known }: OpenedContract) => whereItStands(known, identity, standingOf(known, identity))?.title
  const asIt = async (opened: OpenedContract, publishedKeyOf: Parameters<typeof askWhoSigned>[1]) => {
    const shown: OpenedContract[] = []
    await askWhoSigned(opened, publishedKeyOf, (now) => shown.push(now))
    return shown
  }

  it('is asked of each, and nothing is said to be signed before they answered', async () => {
    const { opened, frodos, sams } = await signedByBoth()
    const answer: Record<string, (key: string) => void> = {}
    const shown: OpenedContract[] = []
    const asking = askWhoSigned(opened, (who) => new Promise((resolve) => (answer[who] = resolve)), (now) => shown.push(now))

    expect(opened.signers.map((signer) => signer.signature)).toEqual(['checking', 'checking'])
    expect(lineOf(opened)).toBe('Checking the signatures…')
    answer[sam](sams.publicKeyJwk)
    await vi.waitFor(() => expect(shown.length).toBe(1))
    expect(shown[0].signers.map((signer) => signer.signature)).toEqual(['checking', 'theirs'])
    expect(lineOf(shown[0])).toBe('Checking the signatures…')
    answer[identity](frodos.publicKeyJwk)
    await asking
    expect(shown[1].signers.map((signer) => signer.signature)).toEqual(['theirs', 'theirs'])
    expect(lineOf(shown[1])).toBe('Signed by everybody')
  })

  it.each([
    ['publishes another key', async () => (await signerWithANewKey(sam)).publicKeyJwk, 'another key', [identity]],
    ['publishes none: that is no answer, and waits', async () => undefined, 'not checked', [identity, sam]],
  ])('when that identity %s: the contract is one to trust all the same, and who signed counts without a key that changed', async (_, samsKey, is, signed) => {
    const { opened, frodos } = await signedByBoth()

    const last = await askWhoSigned(opened, async (who) => (who === sam ? samsKey() : frodos.publicKeyJwk))

    expect(last.signers.map((signer) => signer.signature)).toEqual(['theirs', is])
    expect(last).toMatchObject({ notTrusted: undefined, fails: undefined, known: { signed, signatures: { [sam]: is } } })
  })

  it('is not known when that identity is not reached: that is no reason not to trust it, and no signature either', async () => {
    const { opened, frodos } = await signedByBoth()

    const last = (await asIt(opened, async (who) => (who === sam ? Promise.reject(new TypeError('fetch failed')) : frodos.publicKeyJwk))).at(-1)!

    expect(last.signers.map((signer) => signer.signature)).toEqual(['theirs', 'not checked'])
    expect(last.notTrusted).toBeUndefined()
    expect(lineOf(last)).toBe('Not every signature could be checked now')
  })

  it('is asked anew each time: who was not reached can be by then, and who was may have another key', async () => {
    const { opened, frodos, sams } = await signedByBoth()
    const keys = [undefined, sams.publicKeyJwk, (await signerWithANewKey(sam)).publicKeyJwk]

    const found: unknown[] = []
    let now = opened
    for (const key of keys) {
      now = await askWhoSigned(now, async (who) => (who === sam ? key : frodos.publicKeyJwk))
      found.push(now.known.signatures?.[sam])
    }

    expect(found).toEqual(['not checked', 'theirs', 'another key'])
  })

  it('is found out for the list, and the page takes that over, and nothing else: it has the documents', async () => {
    const { signed, frodos } = await signedByBoth()
    const page = await open(received(), documents, readerOf(signed), sam)
    const forTheList = await askWhoSigned(await openContract(received(), readerOf(signed), sam), async (who) => (who === sam ? undefined : frodos.publicKeyJwk))

    const { known } = withKeys(page, forTheList.known)

    expect(known).toMatchObject({ documentsMissing: false, signatures: { [identity]: 'theirs', [sam]: 'not checked' } })
  })

  it('is asked of nobody when the envelope is not what was signed', async () => {
    const { signed } = await signedByBoth()
    const opened = await openedOf({ ...signed, Envelope: { ...signed.Envelope, TimeStamp: '2026-01-01T00:00:00Z' } })

    expect(await asIt(opened, () => expect.unreachable())).toEqual([])
  })
})

describe('a contract that its organizer makes something else of after the reader signed it', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  const signedBySam = async () => {
    const made = await aContract()
    const { opened } = await openedAt(made.sams)
    await sign(made.sams)
    return { ...made, before: opened }
  }
  // It shows what Sam signed, with his documents and with Frodo's signature, and says what became of it
  const expectWhatWasSigned = async (sams: Side, before: OpenedContract, organizerDid: 'changed' | 'removed') => {
    const { contract, opened } = await openedAt(sams)
    expect(opened).toMatchObject({ title: 'A contract with Sam', deadline: before.deadline, envelope: { Envelope: before.envelope!.Envelope } })
    expect(opened.files.map(({ name, isAnother, stored }) => [name, isAnother, !!stored])).toEqual([['annex.txt', false, true]])
    expect(await blobBytes(await wholeFile(opened.files[0], contractReader(sams.client, contract, opened.documents)))).toEqual(annex)
    expect(opened.notTrusted).toBeUndefined()
    expect(opened.known).toMatchObject({ organizerDid, signatures: { [identity]: 'theirs', [sam]: 'theirs' } })
    expect(await checkIntact(opened.envelope!)).toEqual({ intact: true, complete: true })
    const answers = await listAnswers(sams.client)
    expect(standingOf(opened.known, sam, answers)).toMatchObject({ is: 'signed', youSigned: true, may: { sign: false, decline: false } })
    expect(mustGo(contract, opened, sam, answers)).toBeUndefined()
    return contract
  }

  it('is shown as they signed it when it has another envelope', async () => {
    const { frodo, asked, sams, before } = await signedBySam()
    const { contract: his, opened } = await openedAt(frodo)
    const { Contents: contents, Signers: signers, AdditionalInfo: info } = opened.envelope!.Envelope
    const another = createEnvelope({ type: 'contract', contents, signers, additionalInfo: { ...info, title: 'Sam gives away his garden' } })
    await changeContract(frodo.client, his, { envelope: await signEnvelope(another, frodo.signer) }, { recipients: [sam], sendTo: { [sam]: sams.drive.publicKeyJwk } })
    deliver(contractsIn(frodo)[0], asked)

    await expectWhatWasSigned(sams, before, 'changed')
  })

  // The envelope is the same one, and with it what a signature is over
  it.each<[string, (signed: SignedEnvelope) => SignedEnvelope]>([
    ['is taken out of it', (signed) => ({ ...signed, Signatures: [] })],
    ['holds no longer', ({ Signatures: [one], ...signed }) => ({ ...signed, Signatures: [{ ...one, TimeStamp: '2026-01-01T00:00:00Z' }] })],
  ])('is shown as they signed it when the signature of its organizer %s', async (_, change) => {
    const { frodo, asked, sams, before } = await signedBySam()
    const { contract: his, opened } = await openedAt(frodo)
    await changeContract(frodo.client, his, { envelope: change(opened.envelope!) }, { recipients: [sam], sendTo: { [sam]: sams.drive.publicKeyJwk } })
    deliver(contractsIn(frodo)[0], asked)

    await expectWhatWasSigned(sams, before, 'changed')
  })

  it('stays in the list, once, when it was taken away, with the documents: these are their own since they signed', async () => {
    const { frodo, sams, before } = await signedBySam()
    const address = pageOf(linkTo.contract((await openedAt(sams)).contract)) as Extract<Page, { is: 'contract' }>
    sams.takenBack(contractsIn(frodo)[0])
    sams.takenBack(documentsIn(frodo)[0])
    expect([contractsIn(sams).length, documentsIn(sams).length]).toEqual([0, 1])

    const contract = await expectWhatWasSigned(sams, before, 'removed')
    expect(contract).toMatchObject({ title: 'A contract with Sam', from: identity })
    const listed = await listContracts(sams.client)
    expect(listed).toHaveLength(1)
    // The address of the page that was open, or that Sam kept, still leads there
    expect(address).toEqual(pageOf(linkTo.contract(listed[0])))
    expect(isSame(listed[0], address)).toBe(true)
    expect(isSame({ ...listed[0], from: merry }, address), 'one of the same id that Merry sent').toBe(false)
  })
})

describe('a document that is shown or downloaded', () => {
  const fileOf = async (bytes: Uint8Array): Promise<OpenedFile> => {
    const name = 'Contract with Sam.pdf'
    return { key: 'a', name, size: bytes.length, content: await contentFromBytes(name, bytes), stored: documents.stored[0], isAnother: false }
  }

  it('is its bytes, all of them, of a type the browser opens nothing for, whatever the sender calls it', async () => {
    const whole = await wholeFile(await fileOf(contract), readerOf(''))

    expect(print(await blobBytes(whole))).toBe(print(contract))
    expect(whole.type).toBe('application/octet-stream')
  })

  it('is not given when one byte of it is another than what the contract names', async () => {
    const refused = await wholeFile(await fileOf(contract.with(3, 0)), readerOf('')).catch((e) => e)

    expect(refused).toBeInstanceOf(NotTheDocument)
    expect(refused.message).toBe('The file Contract with Sam.pdf is not the one the contract names.')
    expect(refused.key).toBe('a')
  })

  it.each([
    ['larger', storedLengthOf(contract.length) + 16],
    ['smaller', storedLengthOf(contract.length) - 16],
    ['of a length nothing encrypted has', storedLengthOf(contract.length) - 1],
  ])('is not read at all when what is stored is %s than the contract says it is', async (_, storedLength) => {
    const signed = await signedWith()
    const [lease, other] = documents.stored
    const others = { ...documents, stored: [{ ...lease, storedLength }, other] }
    const read = vi.fn()
    const reader: ContractReader = { ...readerOf(signed), rangeOf: () => read }

    const opened = await open(received(), others, reader, sam)

    expect(opened.files.map((file) => file.isAnother)).toEqual([true, false])
    expect(maySign(opened)).toBe(false)
    await expect(wholeFile(opened.files[0], reader)).rejects.toBeInstanceOf(NotTheDocument)
    await expect(readyToSign(opened, reader)).rejects.toThrow(opened.notTrusted)
    expect(read).not.toHaveBeenCalled()
  })

  it('that turned out to be another one is said to be, and nobody can sign the contract', async () => {
    const opened = await open(received(), documents, readerOf(await signedWith()), sam)
    expect(maySign(opened)).toBe(true)

    const now = knowing(opened, new Set([opened.files[1].key]))

    expect(now.files.map((file) => file.isAnother)).toEqual([false, true])
    expect(maySign(now)).toBe(false)
    expect(now).toMatchObject({ fails: 'document', notTrusted: 'What came as annex.txt is not the document it names.' })
    expect(knowing(opened, new Set(['of a contract before'])).known).toEqual(opened.known)
  })

  it('stays the same document while signatures are added, so that what was viewed of it stays viewed; in another envelope it is another', async () => {
    const envelope = await madeWith()
    const keysOf = async (signed: SignedEnvelope, came: Documents | undefined = documents) =>
      (await open(received(), came, readerOf(signed), sam)).files.map((file) => file.key)
    const before = await keysOf(envelope)

    expect(new Set(before).size).toBe(2)
    expect(await keysOf(await signEnvelope(envelope, await signerWithANewKey(identity)))).toEqual(before)
    const { Contents: contents } = envelope.Envelope
    for (const other of [await madeWith({ contents, info: { title: 'A garden' } }), await madeWith({ contents, signers: [sam] })])
      for (const key of await keysOf(other)) expect(before).not.toContain(key)
    for (const key of await keysOf(envelope, { ...documents, fileId: 'others' })) expect(before).not.toContain(key)
  })

  it('is called by a name that turns no text around it, and so is the contract', async () => {
    const name = 'Lease ‮fdp.exe'
    const envelope = await madeWith({ contents: [await contentFromBytes(name, contract)], info: { title: 'A ⁧lease\n‏' } })
    const others = { ...documents, stored: [documents.stored[0]] }

    const opened = await open(received(), others, readerOf(envelope), sam)

    expect(opened.title).toBe('A lease')
    expect(opened.files.map((file) => [file.name, file.stored?.key])).toEqual([['Lease fdp.exe', 'file0001']])
  })
})
