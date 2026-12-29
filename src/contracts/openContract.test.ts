import { describe, expect, it } from 'vitest'
import { createEnvelope, envelopeAsJson, type SignedEnvelope } from '../envelope'
import { utf8 } from '../envelope/testSupport'
import type { Contract } from '../files/contractFile'
import type { Documents } from '../files/documentsFile'
import type { ContractReader } from '../files/readPayload'
import { annex, blobBytes, contract, identity, merry, print, sam, signedIntoAStore, storedContract, storedLengthOf } from '../files/testSupport'
import { openContract, typeToOpen, wholeFile } from './openContract'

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
      known: { uniqueId: 'a-unique-id', from: identity, signers: [identity, sam], signed: [identity], deadline, documentsMissing: false },
      envelope: signed,
      notTrusted: undefined,
      title: 'A contract with Sam',
      deadline,
      signers: [
        { identity, signedAt: signed.Signatures[0].TimeStamp },
        { identity: sam, signedAt: undefined },
      ],
      documents,
      files: [
        { name: 'Contract with Sam.pdf', size: contract.length, stored: documents.files[0] },
        { name: 'annex.txt', size: annex.length, stored: documents.files[1] },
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
    const { known } = await openContract(received({ from: merry, cancelled }), undefined, readerOf(await signedWith()), sam)

    expect(known).toEqual({
      uniqueId: 'a-unique-id',
      from: merry,
      signers: [identity, sam],
      signed: [identity],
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

    expect(opened.notTrusted).toMatch(/^What came with it is no signed envelope: /)
    expect(opened.files).toEqual([])
    expect(opened.known).toMatchObject({ signers: [], signed: [], notTrusted: opened.notTrusted })
  })

  it('is not said of one whose envelope could not be read from the identity: that fails', async () => {
    const reader = { ...readerOf(''), envelope: () => Promise.reject(new Error('Nothing for the payload envelope')) }

    await expect(openContract(received(), documents, reader, sam)).rejects.toThrow('Nothing for the payload envelope')
  })
})

describe('a file that is downloaded', () => {
  it('is its bytes, all of them, of a type the browser opens nothing for, whatever the sender calls it', async () => {
    const [file] = documents.files

    const whole = await wholeFile(file, readerOf(''))

    expect(print(await blobBytes(whole))).toBe(print(contract))
    expect(whole.type).toBe('application/octet-stream')
  })
})

describe('a file that opens in a tab', () => {
  it.each([
    ['application/pdf', 'application/pdf'],
    ['image/png', 'image/png'],
    ['image/jpeg', 'image/jpeg'],
    ['text/plain', 'text/plain;charset=utf-8'],
  ])('is a %s', async (type, as) => {
    expect(typeToOpen({ type })).toBe(as)
    expect((await wholeFile(documents.files[1], readerOf(''), as)).type).toBe(as)
  })

  it.each(['text/html', 'image/svg+xml', 'application/xhtml+xml', 'text/xml', 'text/javascript', 'text/plain, text/html', 'constructor', ''])(
    'is no "%s": it would run at the address of the app, or is not known',
    (type) => {
      expect(typeToOpen({ type })).toBeUndefined()
    },
  )
})
