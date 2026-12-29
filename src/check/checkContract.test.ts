import { concatBytes } from '@noble/hashes/utils.js'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { contentFromBytes, createEnvelope, signEnvelope } from '../envelope'
import { signerWithANewKey, utf8 } from '../envelope/testSupport'
import { pieceLength } from '../files/encryptPayload'
import type { ContractReader } from '../files/readPayload'
import type { Contract } from '../files/contractFile'
import { payloadKeyOf, type Documents } from '../files/documentsFile'
import { annex, contract, identity, opened, signedIntoAStore, storedLengthOf, theFiles } from '../files/testSupport'
import { envelopeAsJson } from '../sign/signText'
import { checkContract, fileAnswerInWords, signatureInWords, type ContractCheck } from './checkContract'
import type { KeyAnswer } from './checkEnvelope'

// A contract as it is stored, signed by its only signer, and what a read gives of each payload: its plain bytes
async function aStoredContract() {
  const files = theFiles()
  const { signer, uploads } = await signedIntoAStore({ files, signers: [identity] })

  const stored = new Map<string, Uint8Array>()
  for (const { fileKey, payloads } of [uploads[0].documents, uploads[0].contract])
    for (const payload of payloads) stored.set(payload.key, await opened(payload, fileKey))

  const header = { fileMetadata: {}, sharedSecretEncryptedKeyHeader: undefined }
  const named = files.map(({ name, size, type }, i) => ({ key: payloadKeyOf(i), name, size, type }))
  const documents: Documents = {
    fileId: 'the-documents',
    files: named.map((file) => ({ ...file, storedLength: storedLengthOf(file.size) })),
    header,
  }
  const theContract: Contract = {
    fileId: 'a-file-id',
    uniqueId: 'a-unique-id',
    versionTag: 'a-version-tag',
    created: 1_800_000_000_000,
    from: identity,
    title: 'A contract',
    message: '',
    signers: [identity],
    signed: [identity],
    files: named,
    header,
  }
  const asked: string[] = []
  const reader: ContractReader = {
    envelope: async () => {
      asked.push('envelope')
      return stored.get('envelope')!
    },
    rangeOf: (key) => async (start, end) => {
      asked.push(`${key} ${start}-${end}`)
      return stored.get(key)!.slice(start, end)
    },
  }
  const publishedKeyOf = async () => signer.publicKeyJwk
  return { theContract, documents, stored, reader, asked, publishedKeyOf }
}

const answers = (check: ContractCheck) => check.files.map((file) => `${file.name} ${fileAnswerInWords(file.answer)}`)

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  vi.restoreAllMocks()
})

describe('checking a contract', () => {
  it('says of each file that it is what the envelope holds, and of the envelope what is said of a pasted one', async () => {
    const { theContract, documents, reader, publishedKeyOf } = await aStoredContract()

    const check = await checkContract(theContract, documents, reader, publishedKeyOf)

    expect(answers(check)).toEqual(['Contract with Sam.pdf is the file that was signed', 'annex.txt is the file that was signed'])
    expect(check.envelope).toMatchObject({
      read: true,
      intact: true,
      complete: true,
      contents: [
        { name: 'Contract with Sam.pdf', length: contract.length },
        { name: 'annex.txt', length: annex.length },
      ],
      signatures: [{ identity, key: { is: 'published' } }],
      closures: [],
    })
  })

  it("says of the signer's key what the identity says today", async () => {
    const { theContract, documents, reader } = await aStoredContract()
    const another = await signerWithANewKey(identity)

    const check = await checkContract(theContract, documents, reader, async () => another.publicKeyJwk)

    expect(check.envelope).toMatchObject({ intact: true, signatures: [{ identity, key: { is: 'another' } }] })
    expect(answers(check)).toEqual(['Contract with Sam.pdf is the file that was signed', 'annex.txt is the file that was signed'])
  })

  it('reads the envelope whole and each file in ranges of a piece at most, one file after the other', async () => {
    const { theContract, documents, reader, asked, publishedKeyOf } = await aStoredContract()

    await checkContract(theContract, documents, reader, publishedKeyOf)

    expect(asked).toEqual([
      'envelope',
      `file0001 0-${pieceLength}`,
      `file0001 ${pieceLength}-${2 * pieceLength}`,
      `file0001 ${2 * pieceLength}-${2 * pieceLength + 1040}`,
      'file0002 0-32',
    ])
  })

  it('shows what it knows as it comes: first the files as waiting, then the envelope, then file by file', async () => {
    const { theContract, documents, reader, publishedKeyOf } = await aStoredContract()
    const shown: string[] = []

    const check = await checkContract(theContract, documents, reader, publishedKeyOf, (known) => {
      const line = `${known.envelope ? 'envelope read' : 'no envelope yet'}: ${known.files.map((file) => file.answer).join(', ')}`
      if (shown.at(-1) !== line) shown.push(line)
    })

    expect(shown).toEqual([
      'no envelope yet: waiting, waiting',
      'envelope read: waiting, waiting',
      'envelope read: held, waiting',
      'envelope read: held, held',
    ])
    expect(fileAnswerInWords('waiting')).toBe('checking…')
    expect(check.files.map((file) => file.answer)).toEqual(['held', 'held'])
  })

  it.each([
    ['one byte is another', (plain: Uint8Array) => plain.with(3, plain[3] ^ 1)],
    ['a byte is missing at the end', (plain: Uint8Array) => plain.subarray(0, plain.length - 1)],
    ['a byte follows the end', (plain: Uint8Array) => concatBytes(plain, Uint8Array.of(0))],
    ['there is nothing', () => new Uint8Array()],
  ])('says a file is not what the envelope holds when %s, and still says it of the other', async (_, changed) => {
    const { theContract, documents, stored, reader, publishedKeyOf } = await aStoredContract()
    const other = changed(annex)
    stored.set('file0002', other)
    documents.files[1].storedLength = storedLengthOf(other.length)

    const check = await checkContract(theContract, documents, reader, publishedKeyOf)

    expect(answers(check)).toEqual(['Contract with Sam.pdf is the file that was signed', 'annex.txt is not the file that was signed'])
  })

  it('says a file is not what the envelope holds when the envelope has no content of its name, and that the one it holds is not here', async () => {
    const { theContract, documents, reader, asked, publishedKeyOf } = await aStoredContract()
    documents.files[1].name = 'Annex.txt'

    const check = await checkContract(theContract, documents, reader, publishedKeyOf)

    expect(answers(check)).toEqual([
      'Contract with Sam.pdf is the file that was signed',
      'Annex.txt is not the file that was signed',
      'annex.txt was signed, and did not come with this contract',
    ])
    expect(asked.filter((ask) => ask.startsWith('file0002')), 'it is not read').toEqual([])
  })

  it('says so when the envelope holds two contents of one name: only one of them can have come', async () => {
    const { theContract, documents, stored, reader, publishedKeyOf } = await aStoredContract()
    const contents = [await contentFromBytes('annex.txt', annex), await contentFromBytes('annex.txt', utf8('Another annex.'))]
    const signer = await signerWithANewKey(identity)
    stored.set('envelope', utf8(envelopeAsJson(await signEnvelope(createEnvelope({ type: 'contract', contents }), signer))))
    documents.files.shift()

    const check = await checkContract(theContract, documents, reader, publishedKeyOf)

    expect(answers(check)).toEqual(['annex.txt is the file that was signed', 'annex.txt was signed, and did not come with this contract'])
  })

  it('compares nothing while the documents are still on their way: that is said of each that was signed, and of the envelope what it is', async () => {
    const { theContract, reader, asked, publishedKeyOf } = await aStoredContract()

    const check = await checkContract(theContract, undefined, reader, publishedKeyOf)

    expect(answers(check)).toEqual([
      'Contract with Sam.pdf was not compared: it is still on its way',
      'annex.txt was not compared: it is still on its way',
    ])
    expect(check.envelope).toMatchObject({ intact: true, signatures: [{ identity, key: { is: 'published' } }] })
    expect(asked).toEqual(['envelope'])
  })

  it('gives the envelope as it is stored, to look at and to keep', async () => {
    const { theContract, documents, stored, reader, publishedKeyOf } = await aStoredContract()

    expect(utf8((await checkContract(theContract, documents, reader, publishedKeyOf)).json!)).toEqual(stored.get('envelope'))
  })

  it('compares nothing with an envelope that is not intact: no file is read, nobody is asked for a key', async () => {
    const { theContract, documents, stored, reader, asked } = await aStoredContract()
    const json = new TextDecoder().decode(await reader.envelope())
    stored.set('envelope', utf8(json.replace('"title": "A contract with Sam"', '"title": "Another contract"')))
    asked.length = 0
    const askedForAKey = vi.fn()

    const check = await checkContract(theContract, documents, reader, askedForAKey)

    expect(check.envelope).toMatchObject({ read: true, intact: false })
    expect(answers(check)).toEqual([
      'Contract with Sam.pdf was not compared: the signatures do not hold',
      'annex.txt was not compared: the signatures do not hold',
    ])
    expect(asked).toEqual(['envelope'])
    expect(askedForAKey).not.toHaveBeenCalled()
  })

  it('compares nothing when what is stored as the envelope is no signed envelope', async () => {
    const { theContract, documents, stored, reader, asked, publishedKeyOf } = await aStoredContract()
    stored.set('envelope', utf8('{"not":"an envelope"}'))

    const check = await checkContract(theContract, documents, reader, publishedKeyOf)

    expect(check.envelope).toMatchObject({ read: false })
    expect(answers(check)).toEqual([
      'Contract with Sam.pdf was not compared: no signed envelope came with it',
      'annex.txt was not compared: no signed envelope came with it',
    ])
    expect(asked).toEqual(['envelope'])
  })

  it('fails when the envelope cannot be read from the identity', async () => {
    const { theContract, documents, reader, publishedKeyOf } = await aStoredContract()

    const check = checkContract(theContract, documents, { ...reader, envelope: () => Promise.reject(new Error('Could not read the payload envelope')) }, publishedKeyOf)

    await expect(check).rejects.toThrow('Could not read the payload envelope')
  })

  it('fails when a file cannot be read from the identity: that is not an answer about the file', async () => {
    const { theContract, documents, reader, publishedKeyOf } = await aStoredContract()

    const check = checkContract(theContract, documents, { ...reader, rangeOf: () => () => Promise.reject(new Error('Could not read the payload file0001')) }, publishedKeyOf)

    await expect(check).rejects.toThrow('Could not read the payload file0001')
  })
})

describe('a signer of a contract, in words', () => {
  const signature = (key?: KeyAnswer) => ({ identity, time: '2026-12-29T10:00:00Z', key })

  it.each<[string, Parameters<typeof signatureInWords>[1], string | undefined]>([
    ['has not signed yet', undefined, undefined],
    ['signed, and the signature is theirs', signature({ is: 'published' }), 'good'],
    ['signed, asking them whether the signature is theirs…', signature({ is: 'asking' }), undefined],
    ['the signature is not known to be theirs: not the key frodo.dotyou.cloud publishes today', signature({ is: 'another' }), 'bad'],
    ['the signature is not known to be theirs: frodo.dotyou.cloud did not answer in time', signature({ is: 'no answer in time' }), 'bad'],
  ])('%s', (words, signed, is) => {
    expect(signatureInWords(identity, signed)).toEqual({ words, ...(is && { is }) })
  })
})
