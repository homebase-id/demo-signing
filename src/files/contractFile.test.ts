import type { HomebaseFile } from '@homebase-id/js-lib/core'
import { describe, expect, it } from 'vitest'
import type { EncryptedPayload } from './encryptPayload'
import { contentFits, contractChange, contractOf, contractUpload, envelopeKey, maxContentBytes, payloadKeyOf, type About, type Contract } from './contractFile'
import { identity, sam } from './testSupport'

const about: About = {
  title: 'A contract with Sam',
  message: 'Please sign before Friday.',
  deadline: '2026-12-31T22:59:59Z',
  signers: [identity, sam],
  signed: [identity],
}
const fileKey = new Uint8Array(16).fill(1)
const encrypted = (mark: number, type = 'application/octet-stream'): EncryptedPayload => ({
  encrypted: new Blob([new Uint8Array(16).fill(mark)], { type }),
  iv: new Uint8Array(16).fill(mark),
  hash: { algorithm: 'blake3', storedHash: new Uint8Array(32).fill(mark), contentHash: new Uint8Array(48).fill(mark) },
})
const lease = { name: 'Contract with Sam.pdf', size: 1025, type: 'application/pdf' }
const annex = { name: 'annex.txt', size: 0, type: 'text/plain' }

describe('the payload keys of a contract', () => {
  it('are file0001 to file0005 and envelope, each 8 to 10 characters as the identity wants', () => {
    const keys = [0, 1, 2, 3, 4].map(payloadKeyOf)

    expect(keys).toEqual(['file0001', 'file0002', 'file0003', 'file0004', 'file0005'])
    expect(envelopeKey).toBe('envelope')
    for (const key of [...keys, envelopeKey]) expect(key).toMatch(/^[a-z0-9_]{8,10}$/)
  })
})

describe('the upload of a contract', () => {
  const upload = contractUpload(
    fileKey,
    'a-unique-id',
    about,
    [
      { file: lease, payload: encrypted(1) },
      { file: annex, payload: encrypted(2) },
    ],
    encrypted(9, 'application/json'),
  )

  it('is one file with a payload for each file, in their order, and the envelope as one more', () => {
    expect(upload.payloads.map((payload) => payload.key)).toEqual(['file0001', 'file0002', 'envelope'])
  })

  it('hands every payload over as already encrypted, with its own IV and its hash, the envelope too', () => {
    const marks = [1, 2, 9]
    upload.payloads.forEach((payload, i) => {
      expect(payload.skipEncryption, payload.key).toBe(true)
      expect(payload.iv, payload.key).toEqual(new Uint8Array(16).fill(marks[i]))
      expect(payload.hash, payload.key).toEqual(encrypted(marks[i]).hash)
      expect(payload.payload.size, payload.key).toBe(16)
    })
    expect(upload.fileKey, 'the key they were encrypted with goes to js-lib').toBe(fileKey)
  })

  it('keeps what the list shows, and the names, sizes and types of the files, in the content, which is encrypted, and nowhere in the payloads', () => {
    expect(upload.metadata.isEncrypted).toBe(true)
    expect(JSON.parse(upload.metadata.appData.content!)).toEqual({
      ...about,
      files: [
        { key: 'file0001', ...lease },
        { key: 'file0002', ...annex },
      ],
    })
    for (const payload of upload.payloads) {
      expect(Object.keys(payload).sort(), payload.key).toEqual(['hash', 'iv', 'key', 'payload', 'skipEncryption'])
      expect(payload.payload.type).toBe(payload.key === 'envelope' ? 'application/json' : 'application/octet-stream')
    }
  })

  it("is the owner's alone in each identity, may be sent, and has the file type and the unique id of its own", () => {
    expect(upload.metadata.accessControlList).toEqual({ requiredSecurityGroup: 'owner' })
    expect(upload.metadata.allowDistribution).toBe(true)
    expect(upload.metadata.appData).toMatchObject({ fileType: 4101, uniqueId: 'a-unique-id' })
  })
})

describe('a contract that is changed', () => {
  const files = [{ key: 'file0001', ...lease, storedLength: 1040 }]
  const of = { ...about, replaces: { id: 'an-old-unique-id', title: 'The first try' }, reminded: '2026-12-28T08:00:00Z' }
  const read = { fileId: 'a-file-id', uniqueId: 'a-unique-id', versionTag: 'a-version-tag', created: 1, from: identity, ...of, files } as Contract
  const firstOf = (now: About) => contractUpload(fileKey, 'a-unique-id', now, [{ file: lease, payload: encrypted(1) }], encrypted(2)).metadata

  it('with a signature is the same but for who has signed and the envelope, and names the version it was made from', () => {
    const { metadata, payloads } = contractChange(read, { signed: [identity, sam] }, encrypted(9, 'application/json'))

    expect(metadata).toEqual({ ...firstOf({ ...of, signed: [identity, sam] }), versionTag: 'a-version-tag' })
    expect(payloads.map((payload) => [payload.key, payload.iv])).toEqual([['envelope', new Uint8Array(16).fill(9)]])
  })

  it.each<[string, Partial<About>]>([
    ['a cancel', { cancelled: { time: '2026-12-29T12:00:00Z', message: 'We moved.' } }],
    ['a reminder', { reminded: '2026-12-29T12:00:00Z' }],
  ])('with %s is the same but for that, and brings no payload', (_, change) => {
    const { metadata, payloads } = contractChange(read, change)

    expect(metadata).toEqual({ ...firstOf({ ...of, ...change }), versionTag: 'a-version-tag' })
    expect(payloads).toEqual([])
  })
})

describe('a contract read from the drive', () => {
  const stored = (content: string, keys = ['file0001', 'file0002', 'envelope'], from: string | undefined = sam) =>
    ({
      fileId: 'a-file-id',
      fileMetadata: {
        created: 1_800_000_000_000,
        senderOdinId: from,
        versionTag: 'a-version-tag',
        appData: { content, uniqueId: 'a-unique-id' },
        payloads: keys.map((key, i) => ({ key, bytesWritten: 16 * (i + 1) })),
      },
    }) as unknown as HomebaseFile
  const content = JSON.stringify({ ...about, files: [{ key: 'file0001', ...lease }, { key: 'file0002', ...annex }] })

  it('is what the content says, when it was stored, whom it came from, and of each file also the stored length, from its payload', () => {
    const file = stored(content)

    const read = contractOf(file)

    expect(read).toEqual({
      fileId: 'a-file-id',
      uniqueId: 'a-unique-id',
      versionTag: 'a-version-tag',
      created: 1_800_000_000_000,
      from: sam,
      ...about,
      files: [
        { key: 'file0001', ...lease, storedLength: 16 },
        { key: 'file0002', ...annex, storedLength: 32 },
      ],
      header: file,
    })
    expect(read.header, 'the file as it was given, for js-lib to open a payload with').toBe(file)
  })

  it('says what the organizer did with it: which one it replaces, when they reminded, and that they cancelled it', () => {
    const more = {
      replaces: { id: 'an-old-unique-id', title: 'The first try' },
      reminded: '2026-12-28T08:00:00Z',
      cancelled: { time: '2026-12-29T12:00:00Z', message: '' },
    }

    expect(contractOf(changed(more))).toMatchObject(more)
  })

  it('is refused without the unique id that its answers name', () => {
    const file = stored(content)
    delete file.fileMetadata.appData.uniqueId

    expect(() => contractOf(file)).toThrow('The file a-file-id is no contract: it has no unique id')
  })

  const changed = (change: object) => stored(JSON.stringify({ ...JSON.parse(content), ...change }))

  it.each([
    ['its content is not JSON', stored('not json')],
    ['its content has no title or no message', stored('null')],
    ['its content has no title or no message', changed({ message: 7 })],
    ['its deadline is not a time', changed({ deadline: 'Friday' })],
    ['its content does not say who signs', changed({ signers: [] })],
    ['its content does not say who signs', changed({ signed: [{}] })],
    ['it does not say which contract it replaces', changed({ replaces: { id: 'an-id' } })],
    ['its reminder is not a time', changed({ reminded: 'yesterday' })],
    ['it does not say when it was cancelled, or with what message', changed({ cancelled: null })],
    ['it does not say when it was cancelled, or with what message', changed({ cancelled: { time: 'now', message: '' } })],
    ['it does not say when it was cancelled, or with what message', changed({ cancelled: { time: '2026-12-29T12:00:00Z' } })],
    ['its content lists no files', changed({ files: [] })],
    ['its content lists something that is not a file', changed({ files: [{ key: 'file0001', name: 'a' }] })],
    ['it has no payload file0002', stored(content, ['file0001', 'envelope'])],
    ['it has no envelope', stored(content, ['file0001', 'file0002'])],
    ['it does not say who sent it', stored(content, undefined, '')],
  ])('is refused, and why is said, when %s', (why, file) => {
    expect(() => contractOf(file)).toThrow(`The file a-file-id is no contract: ${why}`)
  })
})

describe('the size of the content', () => {
  const { title, message, deadline, signers } = about
  const unsigned = { title, message, deadline, signers }
  const files = [lease]

  it('fits up to the 10,240 characters the identity takes, encrypted and as base64, when everybody has signed and it is cancelled at length', () => {
    const time = '2026-12-29T12:00:00Z'
    const cancelled = { time, message: '你'.repeat(1000) }
    const withMessage = (text: string) => ({
      ...unsigned,
      message: text,
      signed: signers,
      reminded: time,
      cancelled,
      files: [{ key: 'file0001', ...lease }],
    })
    const bytesOf = (text: string) => new TextEncoder().encode(JSON.stringify(withMessage(text))).length
    const longest = 'a'.repeat(maxContentBytes - bytesOf(''))

    expect(contentFits({ ...unsigned, message: longest }, files)).toBe(true)
    expect(contentFits({ ...unsigned, message: longest + 'a' }, files)).toBe(false)
    const stored = (Math.floor(maxContentBytes / 16) + 1) * 16
    expect(Math.ceil(stored / 3) * 4).toBe(10_240)
  })

  it('fits with everything at its limit in plain letters', () => {
    const names = Array.from({ length: 20 }, (_, i) => `somebody${i}.with-a-long-name.example.com`)
    const five = Array.from({ length: 5 }, (_, i) => ({ name: `${i}${'n'.repeat(99)}`, size: 100_000_000, type: 'application/pdf' }))

    expect(contentFits({ title: 't'.repeat(100), message: 'm'.repeat(1000), deadline: about.deadline, signers: names }, five)).toBe(true)
  })
})
