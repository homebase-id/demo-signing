import { concatBytes } from '@noble/hashes/utils.js'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { openContract, withDocuments } from '../contracts/openContract'
import { signerWithANewKey, utf8 } from '../envelope/testSupport'
import { pieceLength } from '../files/encryptPayload'
import type { ContractReader } from '../files/readPayload'
import type { Documents } from '../files/documentsFile'
import { annex, contract, identity, opened, sam, signedIntoAStore, storedContract, storedLengthOf } from '../files/testSupport'
import { checkContract, closureInWords, fileAnswerInWords, signatureInWords, type ContractCheck } from './checkContract'
import type { KeyAnswer } from './checkEnvelope'

// A contract as it is stored, signed by its organizer, and what a read gives of each payload: its plain bytes
async function aStoredContract(signers = [identity, sam]) {
  const { signer, uploads } = await signedIntoAStore({ signers })

  const stored = new Map<string, Uint8Array>()
  for (const { fileKey, payloads } of [uploads[0].documents, uploads[0].contract])
    for (const payload of payloads) stored.set(payload.key, await opened(payload, fileKey))

  const asked: string[] = []
  const reader: ContractReader = {
    envelope: async () => stored.get('envelope')!,
    rangeOf: (key) => async (start, end) => {
      asked.push(`${key} ${start}-${end}`)
      return stored.get(key)!.slice(start, end)
    },
  }
  // As it is on the screen, with what is stored by then
  const open = async (came = true) => {
    const documents: Documents = {
      fileId: 'the-documents',
      versionTag: 'one',
      stored: [...stored].filter(([key]) => key !== 'envelope').map(([key, bytes]) => ({ key, storedLength: storedLengthOf(bytes.length) })),
      header: { fileMetadata: {}, sharedSecretEncryptedKeyHeader: undefined },
    }
    const theContract = storedContract({ uniqueId: uploads[0].contract.metadata.appData.uniqueId })
    return withDocuments(await openContract(theContract, reader, identity), came ? documents : undefined)
  }
  const publishedKeyOf = async () => signer.publicKeyJwk
  return { open, stored, reader, asked, publishedKeyOf }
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
    const { open, reader, publishedKeyOf } = await aStoredContract()

    const check = await checkContract(await open(), reader, publishedKeyOf)

    expect(answers(check)).toEqual(['Contract with Sam.pdf is the file that was signed', 'annex.txt is the file that was signed'])
    expect(check.envelope).toMatchObject({
      read: true,
      intact: true,
      complete: false,
      contents: [
        { name: 'Contract with Sam.pdf', length: contract.length },
        { name: 'annex.txt', length: annex.length },
      ],
      signatures: [{ identity, key: { is: 'published' } }],
      closures: [],
    })
  })

  it("says of the signer's key what the identity says today", async () => {
    const { open, reader } = await aStoredContract()
    const another = await signerWithANewKey(identity)

    const check = await checkContract(await open(), reader, async () => another.publicKeyJwk)

    expect(check.envelope).toMatchObject({ intact: true, signatures: [{ identity, key: { is: 'another' } }] })
    expect(answers(check)).toEqual(['Contract with Sam.pdf is the file that was signed', 'annex.txt is the file that was signed'])
  })

  it('asks nobody whose the signatures are of one that is closed: that was confirmed then, whatever key they have by now', async () => {
    const { open, reader } = await aStoredContract([identity])
    const asked = vi.fn()

    const check = await checkContract(await open(), reader, asked)

    expect(asked).not.toHaveBeenCalled()
    expect(check.envelope).toMatchObject({ complete: true, signatures: [{ identity, key: { is: 'closed over' } }], closures: [{ identity, key: { is: 'closed over' } }] })
    expect(answers(check)).toEqual(['Contract with Sam.pdf is the file that was signed', 'annex.txt is the file that was signed'])
  })

  it('asks everybody of one that is closed while it is not known to be in effect', async () => {
    const { open, reader, publishedKeyOf } = await aStoredContract([identity])
    const contract = await open()
    const known = { ...contract.known, closed: { ...contract.known.closed!, is: 'not checked' as const } }

    const check = await checkContract({ ...contract, known }, reader, publishedKeyOf)

    expect(check.envelope).toMatchObject({ signatures: [{ key: { is: 'published' } }], closures: [{ key: { is: 'published' } }] })
  })

  it('reads each file in ranges of a piece at most, one file after the other', async () => {
    const { open, reader, asked, publishedKeyOf } = await aStoredContract()

    await checkContract(await open(), reader, publishedKeyOf)

    expect(asked).toEqual([
      `file0001 0-${pieceLength}`,
      `file0001 ${pieceLength}-${2 * pieceLength}`,
      `file0001 ${2 * pieceLength}-${2 * pieceLength + 1040}`,
      'file0002 0-32',
    ])
  })

  it('shows what it knows as it comes: first the files as waiting, then the envelope, then file by file', async () => {
    const { open, reader, publishedKeyOf } = await aStoredContract()
    const shown: string[] = []

    const check = await checkContract(await open(), reader, publishedKeyOf, (known) => {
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
    const { open, stored, reader, publishedKeyOf } = await aStoredContract()
    const other = changed(annex)
    stored.set('file0002', other)

    const check = await checkContract(await open(), reader, publishedKeyOf)

    expect(answers(check)).toEqual(['Contract with Sam.pdf is the file that was signed', 'annex.txt is not the file that was signed'])
  })

  it('compares nothing while the documents are still on their way: that is said of each that was signed, and of the envelope what it is', async () => {
    const { open, reader, asked, publishedKeyOf } = await aStoredContract()

    const check = await checkContract(await open(false), reader, publishedKeyOf)

    expect(answers(check)).toEqual([
      'Contract with Sam.pdf was not compared: it is still on its way',
      'annex.txt was not compared: it is still on its way',
    ])
    expect(check.envelope).toMatchObject({ intact: true, signatures: [{ identity, key: { is: 'published' } }] })
    expect(asked).toEqual([])
  })

  it('gives the envelope as it is stored, to look at and to keep', async () => {
    const { open, stored, reader, publishedKeyOf } = await aStoredContract()

    expect(utf8((await checkContract(await open(), reader, publishedKeyOf)).json!)).toEqual(stored.get('envelope'))
  })

  it('compares nothing with an envelope that is not intact: no file is read, nobody is asked for a key, and nothing is said of the files', async () => {
    const { open, stored, reader, asked } = await aStoredContract()
    const json = new TextDecoder().decode(stored.get('envelope'))
    stored.set('envelope', utf8(json.replace('"title": "A contract with Sam"', '"title": "Another contract"')))
    const askedForAKey = vi.fn()

    const check = await checkContract(await open(), reader, askedForAKey)

    expect(check).toMatchObject({ files: [], envelope: { read: true, intact: false } })
    expect(asked).toEqual([])
    expect(askedForAKey).not.toHaveBeenCalled()
  })

  it('fails when a file cannot be read from the identity: that is not an answer about the file', async () => {
    const { open, reader, publishedKeyOf } = await aStoredContract()

    const check = checkContract(await open(), { ...reader, rangeOf: () => () => Promise.reject(new Error('Could not read the payload file0001')) }, publishedKeyOf)

    await expect(check).rejects.toThrow('Could not read the payload file0001')
  })
})

describe('a signer of a contract, in words', () => {
  const signature = (key?: KeyAnswer) => ({ identity, time: '2026-12-29T10:00:00Z', key })

  it.each<[string, Parameters<typeof signatureInWords>[1], string | undefined]>([
    ['has not signed yet', undefined, undefined],
    ['signed, and the signature is theirs', signature({ is: 'published' }), 'good'],
    ['signed, asking them whether the signature is theirs…', signature({ is: 'asking' }), undefined],
    ['signed, and the signature was confirmed when the contract took effect', signature({ is: 'closed over' }), 'good'],
    ['signed with a key frodo.dotyou.cloud does not publish now', signature({ is: 'another' }), undefined],
    ['signed, and could not be checked now: frodo.dotyou.cloud did not answer in time', signature({ is: 'no answer in time' }), undefined],
    ['signed, and could not be checked now: frodo.dotyou.cloud publishes no signing key', signature({ is: 'none published' }), undefined],
  ])('%s', (words, signed, is) => {
    expect(signatureInWords(identity, signed)).toEqual({ words, ...(is && { is }) })
  })

  it.each<[string, KeyAnswer, string | undefined]>([
    ['closed it, and the closing is theirs', { is: 'closed over' }, 'good'],
    ['closed it, and the closing is theirs', { is: 'published' }, 'good'],
    ['closed it, asking them whether that is so…', { is: 'asking' }, undefined],
    ['closed it, and that could not be confirmed now: signed with a key frodo.dotyou.cloud does not publish now', { is: 'another' }, undefined],
  ])('who %s', (words, key, is) => {
    expect(closureInWords(identity, signature(key))).toEqual({ words, ...(is && { is }) })
  })
})
