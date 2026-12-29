import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { contentFromBytes, createEnvelope, dataHashOf, envelopeAsJson, signEnvelope, type NewEnvelope, type SignedEnvelope } from '../envelope'
import { closeByHand, signerWithANewKey, utf8 } from '../envelope/testSupport'
import type { Contract } from '../files/contractFile'
import type { Documents } from '../files/documentsFile'
import { changeContract } from '../files/drive'
import type { ContractReader } from '../files/readPayload'
import { NotTheDocument } from '../files/refusal'
import {
  annex,
  blobBytes,
  contract,
  contractsIn,
  identity,
  listAnswers,
  merry,
  print,
  sam,
  signedIntoAStore,
  storedContract,
  storedLengthOf,
} from '../files/testSupport'
import { askWhoSigned, knowing, openContract, wholeFile, type OpenedContract } from './openContract'
import { signOpened } from './signOpened'
import { standingOf } from './standing'
import { aContract, deliver, openedAt, sign } from './testSupport'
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
    ...change,
  })
const documents: Documents = {
  fileId: 'the-documents',
  files: received().files.map((file, i) => ({ ...file, storedLength: storedLengthOf([contract, annex][i].length) })),
  header: { fileMetadata: {}, sharedSecretEncryptedKeyHeader: undefined },
}
const readerOf = (envelope: SignedEnvelope | string): ContractReader => ({
  envelope: async () => utf8(typeof envelope === 'string' ? envelope : envelopeAsJson(envelope)),
  rangeOf: (key) => async (start, end) => (key === 'file0001' ? contract : annex).slice(start, end),
})
const signedWith = async (change: Parameters<typeof signedIntoAStore>[0] = {}) => (await signedIntoAStore(change)).signed

describe('a contract that is opened', () => {
  it('goes by its envelope: the title, the deadline, who signs and when each signed, and the files, whatever the list says', async () => {
    const signed = await signedWith()

    const opened = await openContract(received(), documents, readerOf(signed), sam)

    expect(opened).toEqual({
      known: {
        uniqueId: 'a-unique-id',
        from: identity,
        signers: [identity, sam],
        signed: [identity],
        signatures: { [identity]: 'checking' },
        dataHash: signed.Signatures[0].DataHash,
        deadline,
        documentsMissing: false,
      },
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
        { key: expect.any(String), name: 'Contract with Sam.pdf', size: contract.length, content: signed.Envelope.Contents[0], stored: documents.files[0], isAnother: false },
        { key: expect.any(String), name: 'annex.txt', size: annex.length, content: signed.Envelope.Contents[1], stored: documents.files[1], isAnother: false },
      ],
    })
  })

  it('says of a file the envelope holds that it did not come, and leaves out one that the envelope does not hold', async () => {
    const [lease, another] = documents.files
    const others = { ...documents, files: [lease, { ...another, name: 'other.txt' }] }
    const opened = await openContract(received(), others, readerOf(await signedWith()), sam)

    expect(opened.files.map(({ name, stored }) => [name, stored?.key])).toEqual([
      ['Contract with Sam.pdf', 'file0001'],
      ['annex.txt', undefined],
    ])
  })

  it('gives what its standing goes by from the envelope, but for the cancel, which only the organizer can say', async () => {
    const cancelled = { time: '2026-12-29T12:00:00Z', message: 'We moved.' }
    const signed = await signedWith()
    const { known } = await openContract(received({ from: merry, cancelled }), undefined, readerOf(signed), sam)

    expect(known).toEqual({
      uniqueId: 'a-unique-id',
      from: merry,
      signers: [identity, sam],
      signed: [identity],
      signatures: { [identity]: 'checking' },
      dataHash: await dataHashOf(signed.Envelope),
      deadline,
      cancelled,
      documentsMissing: true,
      notTrusted: 'It came from merry.dotyou.cloud, and names frodo.dotyou.cloud as its organizer.',
    })
  })

  it('is opened too while its documents are still on their way, and names them', async () => {
    const opened = await openContract(received(), undefined, readerOf(await signedWith()), sam)

    expect(opened).toMatchObject({ documents: undefined, notTrusted: undefined, title: 'A contract with Sam' })
    expect(opened.files.map(({ name, stored }) => [name, stored])).toEqual([
      ['Contract with Sam.pdf', undefined],
      ['annex.txt', undefined],
    ])
  })

  it('may have been signed by nobody yet: that is no reason not to trust it', async () => {
    const { Envelope: envelope } = await signedWith()

    const opened = await openContract(received(), documents, readerOf({ Envelope: envelope, Signatures: [], NotariusPublicus: [] }), sam)

    expect(opened.notTrusted).toBeUndefined()
    expect(opened.signers.map((signer) => signer.signedAt)).toEqual([undefined, undefined])
  })

  it('of the organizer is trusted when the organizer does not sign', async () => {
    const envelope = createEnvelope({
      type: 'contract',
      contents: (await signedWith()).Envelope.Contents,
      signers: [sam],
      additionalInfo: { title: 'A', organizer: identity },
    })

    expect((await openContract(received(), documents, readerOf(envelope), identity)).notTrusted).toBeUndefined()
  })
})

describe('a contract that is not to be trusted', () => {
  it('names another organizer than the identity that sent it', async () => {
    const opened = await openContract(received({ from: merry }), documents, readerOf(await signedWith()), sam)

    expect(opened.notTrusted).toBe('It came from merry.dotyou.cloud, and names frodo.dotyou.cloud as its organizer.')
  })

  it('names no organizer', async () => {
    const envelope = createEnvelope({ type: 'contract', contents: (await signedWith()).Envelope.Contents, signers: [sam] })

    const opened = await openContract(received(), documents, readerOf(envelope), sam)

    expect(opened.notTrusted).toBe('It came from frodo.dotyou.cloud, and does not say who its organizer is.')
  })

  it.each([
    ['names others as its signers', [identity, merry]],
    ['names only the one who sent it', [identity]],
  ])('was sent to the reader, and %s', async (_, signers) => {
    const opened = await openContract(received(), documents, readerOf(await signedWith({ signers })), sam)

    expect(opened.notTrusted).toBe('It was sent to you, and you are not on its list of signers.')
  })

  it('was changed after it was signed: nobody is said to have signed it', async () => {
    const json = envelopeAsJson(await signedWith()).replace('"title": "A contract with Sam"', '"title": "Another contract"')

    const opened = await openContract(received(), documents, readerOf(json), sam)

    expect(opened.notTrusted).toBe('The signature of frodo.dotyou.cloud does not cover this envelope')
    expect(opened.signers.map((signer) => signer.signedAt)).toEqual([undefined, undefined])
    expect(opened.known).toMatchObject({ signed: [], notTrusted: opened.notTrusted })
  })

  it('has something else for an envelope', async () => {
    const opened = await openContract(received(), documents, readerOf('{"not":"an envelope"}'), sam)

    expect(opened.notTrusted).toMatch(/^What came with it cannot be read as a signed envelope: /)
    expect(opened.files).toEqual([])
    expect(opened.known).toMatchObject({ signers: [], signed: [], notTrusted: opened.notTrusted })
  })

  it('is not said of one whose envelope could not be read from the identity: that fails', async () => {
    const reader = { ...readerOf(''), envelope: () => Promise.reject(new Error('Nothing for the payload envelope')) }

    await expect(openContract(received(), documents, reader, sam)).rejects.toThrow('Nothing for the payload envelope')
  })
})

// The envelope of a contract of Frodo's with Sam that nobody signed, made by hand with something of it another
const madeWith = async (change: Partial<NewEnvelope> & { info?: Record<string, unknown> } = {}): Promise<SignedEnvelope> => {
  const { info, ...parts } = change
  const contents = [await contentFromBytes('Contract with Sam.pdf', contract), await contentFromBytes('annex.txt', annex)]
  const additionalInfo = { title: 'A lease', organizer: identity, ...info } as NewEnvelope['additionalInfo']
  return createEnvelope({ type: 'contract', contents, signers: [identity, sam], additionalInfo, ...parts })
}
const openedOf = async (envelope: SignedEnvelope, change?: Partial<Contract>) => openContract(received(change), documents, readerOf(envelope), sam)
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
    let opened = await openContract(received(), documents, readerOf(signed), merry)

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

    const opened = await openContract(received(), documents, readerOf(signed), sam, sent + 60 * minutes)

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
    const opened = await openedOf(await madeWith({ signers: [sam, ...many(19)], contents: await contents(many(5)) }))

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
    return { signed, frodos, sams, opened: await openContract(received(), documents, readerOf(signed), identity) }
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
    ['publishes another key', async () => (await signerWithANewKey(sam)).publicKeyJwk, 'not the key sam.dotyou.cloud publishes today'],
    ['publishes none', async () => undefined, 'sam.dotyou.cloud publishes no signing key'],
  ])('is not theirs when that identity %s: the contract is not to be trusted', async (_, samsKey, why) => {
    const { opened, frodos } = await signedByBoth()

    const last = (await asIt(opened, async (who) => (who === sam ? samsKey() : frodos.publicKeyJwk))).at(-1)!

    expect(last.signers.map((signer) => signer.signature)).toEqual(['theirs', 'not theirs'])
    expect(last.notTrusted).toBe(`The signature in the name of sam.dotyou.cloud is not theirs: ${why}.`)
    expect(last.known.notTrusted).toBe(last.notTrusted)
  })

  it('is not known when that identity is not reached: that is no reason not to trust it, and no signature either', async () => {
    const { opened, frodos } = await signedByBoth()

    const last = (await asIt(opened, async (who) => (who === sam ? Promise.reject(new TypeError('fetch failed')) : frodos.publicKeyJwk))).at(-1)!

    expect(last.signers.map((signer) => signer.signature)).toEqual(['theirs', 'not checked'])
    expect(last.notTrusted).toBeUndefined()
    expect(lineOf(last)).toBe('Not every signature could be checked now')
  })

  it('is asked once while the page is loaded, but for an identity that did not confirm it', async () => {
    const { opened, frodos, sams } = await signedByBoth()
    const asked: string[] = []
    let samIsThere = false
    const publishedKeyOf = async (who: string) => {
      asked.push(who)
      if (who !== sam) return frodos.publicKeyJwk
      if (samIsThere) return sams.publicKeyJwk
      throw new TypeError('fetch failed')
    }

    await asIt(opened, publishedKeyOf)
    samIsThere = true
    const last = (await asIt(opened, publishedKeyOf)).at(-1)!
    await asIt(opened, publishedKeyOf)

    expect(asked).toEqual([identity, sam, sam])
    expect(last.signers.map((signer) => signer.signature)).toEqual(['theirs', 'theirs'])
  })

  it('is asked of nobody when the envelope is not what was signed', async () => {
    const { signed } = await signedByBoth()
    const opened = await openedOf({ ...signed, Envelope: { ...signed.Envelope, TimeStamp: '2026-01-01T00:00:00Z' } })

    expect(await asIt(opened, () => expect.unreachable())).toEqual([])
  })
})

describe('a contract whose envelope the organizer changed after somebody signed', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('is not the one they signed: they are not said to have signed it, and can sign it anew', async () => {
    const { frodo, asked, sams } = await aContract()
    await sign(sams)
    const answers = await listAnswers(sams.client)
    const before = await openedAt(sams)
    expect(standingOf(before.opened.known, sam, answers)).toMatchObject({ answered: 'signed', youSigned: true, may: { sign: false } })

    // Frodo puts another title on it, signs that, and sends it as a change of the same contract
    const { contract: his, opened } = await openedAt(frodo)
    const { Contents: contents, Signers: signers } = opened.envelope!.Envelope
    const another = createEnvelope({ type: 'contract', contents, signers, additionalInfo: { title: 'Sam gives away his garden', organizer: identity } })
    const envelope = await signEnvelope(another, frodo.signer)
    await changeContract(frodo.client, his, { envelope }, { recipients: [sam], sendTo: { [sam]: sams.drive.publicKeyJwk } })
    deliver(contractsIn(frodo)[0], asked)

    const { known } = (await openedAt(sams)).opened
    const standing = standingOf(known, sam, answers)
    expect(standing).toMatchObject({ is: 'waiting for you', answered: undefined, youSigned: false, signedAnother: true, may: { sign: true, decline: true } })
    expect(whereItStands(known, sam, standing)?.title).toBe('The contract is not the one you signed')
    await sign(sams)
    expect(standingOf(known, sam, await listAnswers(sams.client))).toMatchObject({ answered: 'signed', youSigned: true })
  })
})

describe('a document that is shown or downloaded', () => {
  const contentOf = async (bytes: Uint8Array) => contentFromBytes('Contract with Sam.pdf', bytes)

  it('is its bytes, all of them, of a type the browser opens nothing for, whatever the sender calls it', async () => {
    const whole = await wholeFile(await contentOf(contract), documents.files[0], readerOf(''))

    expect(print(await blobBytes(whole))).toBe(print(contract))
    expect(whole.type).toBe('application/octet-stream')
  })

  it('is not given when one byte of it is another than what the contract names', async () => {
    const refused = await wholeFile(await contentOf(contract.with(3, 0)), documents.files[0], readerOf('')).catch((e) => e)

    expect(refused).toBeInstanceOf(NotTheDocument)
    expect(refused.message).toBe('The file Contract with Sam.pdf is not the one the contract names.')
    expect(refused.file).toBe(documents.files[0])
  })

  it.each([
    ['larger', storedLengthOf(contract.length) + 16],
    ['smaller', storedLengthOf(contract.length) - 16],
    ['of a length nothing encrypted has', storedLengthOf(contract.length) - 1],
  ])('is not read at all when what is stored is %s than the contract says it is', async (_, storedLength) => {
    const signed = await signedWith()
    const [lease, other] = documents.files
    const others = { ...documents, files: [{ ...lease, storedLength }, other] }
    const read = vi.fn()
    const reader: ContractReader = { ...readerOf(signed), rangeOf: () => read }

    const opened = await openContract(received(), others, reader, sam)

    expect(opened.files.map((file) => file.isAnother)).toEqual([true, false])
    expect(maySign(opened)).toBe(false)
    const { content, stored } = opened.files[0]
    await expect(wholeFile(content, stored!, reader)).rejects.toBeInstanceOf(NotTheDocument)
    await expect(signOpened({ envelope: signed, documents: others }, reader, await signerWithANewKey(sam))).rejects.toBeInstanceOf(NotTheDocument)
    expect(read).not.toHaveBeenCalled()
  })

  it('that turned out to be another one is said to be, and nobody can sign the contract', async () => {
    const opened = await openContract(received(), documents, readerOf(await signedWith()), sam)
    expect(maySign(opened)).toBe(true)

    const now = knowing(opened, new Set([opened.files[1].key]))

    expect(now.files.map((file) => file.isAnother)).toEqual([false, true])
    expect(maySign(now)).toBe(false)
    expect(now).toMatchObject({ fails: 'document', notTrusted: 'The document annex.txt is not the one it names.' })
    expect(knowing(opened, new Set(['of a contract before'])).known).toEqual(opened.known)
  })

  it('stays the same document while signatures are added, so that what was viewed of it stays viewed; in another envelope it is another', async () => {
    const envelope = await madeWith()
    const keysOf = async (signed: SignedEnvelope, came: Documents | undefined = documents) =>
      (await openContract(received(), came, readerOf(signed), sam)).files.map((file) => file.key)
    const before = await keysOf(envelope)

    expect(new Set(before).size).toBe(2)
    expect(await keysOf(await signEnvelope(envelope, await signerWithANewKey(identity)))).toEqual(before)
    const { Contents: contents } = envelope.Envelope
    for (const other of [await madeWith({ contents, info: { deadline } }), await madeWith({ contents, signers: [sam] })])
      for (const key of await keysOf(other)) expect(before).not.toContain(key)
    for (const key of await keysOf(envelope, { ...documents, fileId: 'others' })) expect(before).not.toContain(key)
  })

  it('is called by a name that turns no text around it, and so is the contract', async () => {
    const name = 'Lease ‮fdp.exe'
    const envelope = await madeWith({ contents: [await contentFromBytes(name, contract)], info: { title: 'A ⁧lease\n‏' } })
    const others = { ...documents, files: [{ ...documents.files[0], name }] }

    const opened = await openContract(received(), others, readerOf(envelope), sam)

    expect(opened.title).toBe('A lease')
    expect(opened.files.map((file) => [file.name, file.stored?.key])).toEqual([['Lease fdp.exe', 'file0001']])
  })
})
