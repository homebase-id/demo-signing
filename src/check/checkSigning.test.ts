import { cbcDecrypt } from '@homebase-id/js-lib/helpers'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { signerWithANewKey } from '../envelope/testSupport'
import { pieceLength } from '../files/encryptPayload'
import type { Signing, SigningUpload } from '../files/storedSigning'
import { bytesOf, bytesOfLength, joined } from '../files/testSupport'
import { signAndStore } from '../sign/signFiles'
import { checkSigning, fileAnswerInWords, type SigningCheck, type SigningReader } from './checkSigning'

const identity = 'frodo.dotyou.cloud'
const contract = bytesOfLength(pieceLength + 1025)
const annex = new TextEncoder().encode('Annex: one second breakfast.\n')
const utf8 = (text: string) => new TextEncoder().encode(text)

const padded = (plain: Uint8Array) => {
  const padding = 16 - (plain.length % 16)
  return joined([plain, new Uint8Array(padding).fill(padding)])
}

// A signing as it is stored, and what a ranged read gives of each payload: its plain bytes with the padding on them
async function aStoredSigning() {
  const signer = await signerWithANewKey(identity)
  const uploads: SigningUpload[] = []
  const files = [new File([contract], 'contract.pdf', { type: 'application/pdf' }), new File([annex], 'annex.txt', { type: 'text/plain' })]
  await signAndStore(files, signer, async (upload) => void uploads.push(upload))
  const { fileKey, payloads } = uploads[0]

  const stored = new Map<string, Uint8Array>()
  for (const payload of payloads) {
    const iv = 'iv' in payload ? payload.iv : undefined
    stored.set(payload.key, padded(await cbcDecrypt(await bytesOf(payload.payload), iv!, fileKey)))
  }

  const signing: Signing = {
    fileId: 'a-file-id',
    created: 1_800_000_000_000,
    files: files.map((file, i) => ({
      key: `file000${i + 1}`,
      name: file.name,
      size: file.size,
      type: file.type,
      storedLength: stored.get(`file000${i + 1}`)!.length,
    })),
  }
  const asked: string[] = []
  const reader: SigningReader = {
    envelope: async () => {
      asked.push('envelope')
      return stored.get('envelope')!.subarray(0, stored.get('envelope')!.length - stored.get('envelope')!.at(-1)!)
    },
    rangeOf: (key) => async (start, end) => {
      asked.push(`${key} ${start}-${end}`)
      return stored.get(key)!.slice(start, end)
    },
  }
  const publishedKeyOf = async () => signer.publicKeyJwk
  return { signing, stored, reader, asked, publishedKeyOf }
}

const answers = (check: SigningCheck) => check.files.map((file) => `${file.name} ${fileAnswerInWords(file.answer, check.envelope)}`)

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  vi.restoreAllMocks()
})

describe('checking a stored signing', () => {
  it('says of each file that it is what the envelope holds, and of the envelope what is said of a pasted one', async () => {
    const { signing, reader, publishedKeyOf } = await aStoredSigning()

    const check = await checkSigning(signing, reader, publishedKeyOf)

    expect(answers(check)).toEqual(['contract.pdf is what the envelope holds', 'annex.txt is what the envelope holds'])
    expect(check.envelope).toMatchObject({
      read: true,
      intact: true,
      complete: undefined,
      contents: [
        { name: 'contract.pdf', length: contract.length },
        { name: 'annex.txt', length: annex.length },
      ],
      signatures: [{ identity, key: { is: 'published' } }],
      closures: [],
    })
  })

  it("says of the signer's key what the identity says today", async () => {
    const { signing, reader } = await aStoredSigning()
    const another = await signerWithANewKey(identity)

    const check = await checkSigning(signing, reader, async () => another.publicKeyJwk)

    expect(check.envelope).toMatchObject({ intact: true, signatures: [{ identity, key: { is: 'another' } }] })
    expect(answers(check)).toEqual(['contract.pdf is what the envelope holds', 'annex.txt is what the envelope holds'])
  })

  it('reads the envelope whole and each file in ranges of a piece at most, one file after the other', async () => {
    const { signing, reader, asked, publishedKeyOf } = await aStoredSigning()

    await checkSigning(signing, reader, publishedKeyOf)

    expect(asked).toEqual([
      'envelope',
      `file0001 0-${pieceLength}`,
      `file0001 ${pieceLength}-${pieceLength + 1040}`,
      'file0002 0-32',
    ])
  })

  it('shows what it knows as it comes: first the files as waiting, then the envelope, then file by file', async () => {
    const { signing, reader, publishedKeyOf } = await aStoredSigning()
    const shown: string[] = []

    const check = await checkSigning(signing, reader, publishedKeyOf, (known) => {
      const line = `${known.envelope ? 'envelope read' : 'no envelope yet'}: ${known.files.map((file) => file.answer.is).join(', ')}`
      if (shown.at(-1) !== line) shown.push(line)
    })

    expect(shown).toEqual([
      'no envelope yet: waiting, waiting',
      'envelope read: waiting, waiting',
      'envelope read: held, waiting',
      'envelope read: held, held',
    ])
    expect(fileAnswerInWords({ is: 'waiting' }, undefined)).toBe('checking…')
    expect(check.files.map((file) => file.answer.is)).toEqual(['held', 'held'])
  })

  it.each([
    ['one byte is another', (plain: Uint8Array) => plain.with(3, plain[3] ^ 1)],
    ['a byte is missing at the end', (plain: Uint8Array) => plain.subarray(0, plain.length - 1)],
    ['a byte follows the end', (plain: Uint8Array) => joined([plain, Uint8Array.of(0)])],
    ['there is nothing', () => new Uint8Array()],
  ])('says a file is not what the envelope holds when %s, and still says it of the other', async (_, changed) => {
    const { signing, stored, reader, publishedKeyOf } = await aStoredSigning()
    const other = padded(changed(annex))
    stored.set('file0002', other)
    signing.files[1].storedLength = other.length

    const check = await checkSigning(signing, reader, publishedKeyOf)

    expect(answers(check)).toEqual(['contract.pdf is what the envelope holds', 'annex.txt is not what the envelope holds'])
  })

  it('says a file is not what the envelope holds when the envelope has no content of its name, and does not read it', async () => {
    const { signing, reader, asked, publishedKeyOf } = await aStoredSigning()
    signing.files[1].name = 'Annex.txt'

    const check = await checkSigning(signing, reader, publishedKeyOf)

    expect(answers(check)).toEqual(['contract.pdf is what the envelope holds', 'Annex.txt is not what the envelope holds'])
    expect(asked.filter((ask) => ask.startsWith('file0002'))).toEqual([])
  })

  it.each([
    ['do not end in padding', () => bytesOfLength(32)],
    ['are not whole blocks', () => bytesOfLength(24)],
  ])('says a file could not be opened when its stored bytes %s: never that it is what the envelope holds', async (_, storedBytes) => {
    const { signing, stored, reader, publishedKeyOf } = await aStoredSigning()
    stored.set('file0001', storedBytes())
    signing.files[0].storedLength = storedBytes().length

    const check = await checkSigning(signing, reader, publishedKeyOf)

    expect(answers(check)).toEqual([
      'contract.pdf could not be opened: what is stored is not an encrypted file',
      'annex.txt is what the envelope holds',
    ])
  })

  it('compares nothing with an envelope that is not intact: no file is read, nobody is asked for a key', async () => {
    const { signing, stored, reader, asked } = await aStoredSigning()
    const json = new TextDecoder().decode(await reader.envelope())
    stored.set('envelope', padded(utf8(json.replace('"EnvelopeSubType": "files"', '"EnvelopeSubType": "other"'))))
    asked.length = 0
    const askedForAKey = vi.fn()

    const check = await checkSigning(signing, reader, askedForAKey)

    expect(check.envelope).toMatchObject({ read: true, intact: false })
    expect(answers(check)).toEqual([
      'contract.pdf was not compared: the envelope is not intact',
      'annex.txt was not compared: the envelope is not intact',
    ])
    expect(asked).toEqual(['envelope'])
    expect(askedForAKey).not.toHaveBeenCalled()
  })

  it('compares nothing when what is stored as the envelope is no signed envelope', async () => {
    const { signing, stored, reader, asked, publishedKeyOf } = await aStoredSigning()
    stored.set('envelope', padded(utf8('{"not":"an envelope"}')))

    const check = await checkSigning(signing, reader, publishedKeyOf)

    expect(check.envelope).toMatchObject({ read: false })
    expect(answers(check)).toEqual([
      'contract.pdf was not compared: what is stored with it is not a signed envelope',
      'annex.txt was not compared: what is stored with it is not a signed envelope',
    ])
    expect(asked).toEqual(['envelope'])
  })

  it('fails when the envelope cannot be read from the identity', async () => {
    const { signing, reader, publishedKeyOf } = await aStoredSigning()

    const check = checkSigning(signing, { ...reader, envelope: () => Promise.reject(new Error('Could not read the payload envelope')) }, publishedKeyOf)

    await expect(check).rejects.toThrow('Could not read the payload envelope')
  })

  it('fails when a file cannot be read from the identity: that is not an answer about the file', async () => {
    const { signing, reader, publishedKeyOf } = await aStoredSigning()

    const check = checkSigning(signing, { ...reader, rangeOf: () => () => Promise.reject(new Error('Could not read the payload file0001')) }, publishedKeyOf)

    await expect(check).rejects.toThrow('Could not read the payload file0001')
  })
})
