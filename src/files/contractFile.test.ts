import type { HomebaseFile } from '@homebase-id/js-lib/core'
import { describe, expect, it } from 'vitest'
import type { EncryptedPayload } from './encryptPayload'
import { contentFits, contractChange, contractOf, contractUpload, maxContentBytes, type About } from './contractFile'
import { identity, sam, storedContract } from './testSupport'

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

describe('the upload of a contract', () => {
  const upload = contractUpload(fileKey, 'a-unique-id', about, [lease, annex], { signed: about.signed, payload: encrypted(9, 'application/json') })

  it('has the envelope as its one payload, handed over as already encrypted, with its own IV and its hash', () => {
    const { encrypted: payload, iv, hash } = encrypted(9, 'application/json')

    expect(upload.payloads).toEqual([{ key: 'envelope', payload, skipEncryption: true, iv, hash }])
    expect(upload.payloads[0].payload.type).toBe('application/json')
    expect(upload.fileKey, 'the key it was encrypted with goes to js-lib').toBe(fileKey)
  })

  it('keeps what the list shows, and the keys, names, sizes and types of the documents, in the content, which is encrypted', () => {
    expect(upload.metadata.isEncrypted).toBe(true)
    expect(JSON.parse(upload.metadata.appData.content!)).toEqual({
      ...about,
      files: [
        { key: 'file0001', ...lease },
        { key: 'file0002', ...annex },
      ],
    })
  })

  it("is the owner's alone in each identity, may be sent, and has the file type and the unique id of its own", () => {
    expect(upload.metadata.accessControlList).toEqual({ requiredSecurityGroup: 'owner' })
    expect(upload.metadata.allowDistribution).toBe(true)
    expect(upload.metadata.appData).toMatchObject({ fileType: 4101, uniqueId: 'a-unique-id' })
  })
})

describe('a contract that is changed', () => {
  const files = [{ key: 'file0001', ...lease }]
  const of = { ...about, replaces: { id: 'an-old-unique-id', title: 'The first try' }, reminded: '2026-12-28T08:00:00Z' }
  const read = storedContract({ ...of, files })
  const firstOf = ({ signed, ...now }: About) => contractUpload(fileKey, 'a-unique-id', now, [lease], { signed, payload: encrypted(2) }).metadata

  it('with a signature is the same but for who has signed and the envelope, and names the version it was made from', () => {
    const { metadata, payloads } = contractChange(read, {}, { signed: [identity, sam], payload: encrypted(9, 'application/json') })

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
  const stored = (content: string, keys = ['envelope'], from: string | undefined = sam) =>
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

  it('is what the content says, when it was stored, and whom it came from', () => {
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
        { key: 'file0001', ...lease },
        { key: 'file0002', ...annex },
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

  it('has no title and no message that turn the text around them; the messages keep their lines', () => {
    const read = contractOf(
      changed({
        title: 'A \u202Elease\n',
        message: 'Hi,\nplease\u2067 sign.',
        replaces: { id: 'an-id', title: '\u200FThe first' },
        cancelled: { time: '2026-12-29T12:00:00Z', message: 'We\u202E\nmoved.' },
      }),
    )

    expect(read).toMatchObject({ title: 'A lease ', message: 'Hi,\nplease sign.', replaces: { title: 'The first' }, cancelled: { message: 'We\nmoved.' } })
  })

  it('says of nobody that they signed who is no signer, and of nobody twice', () => {
    expect(contractOf(changed({ signers: [identity, sam], signed: [sam, sam, 'merry.dotyou.cloud', sam] })).signed).toEqual([sam])
  })

  it('is refused when it is no contract at all: without the unique id that its answers name, or from nobody', () => {
    const file = stored(content)
    delete file.fileMetadata.appData.uniqueId

    expect(() => contractOf(file)).toThrow('The file a-file-id is no contract: it has no unique id')
    expect(() => contractOf(stored(content, undefined, ''))).toThrow('The file a-file-id is no contract: it does not say who sent it')
  })

  it('says who withdrew and when, and of nobody who is no signer', () => {
    const time = '2026-12-28T07:00:00Z'
    const { metadata } = contractChange(storedContract({ withdrawn: { [sam]: time } }), {})
    expect(JSON.parse(metadata.appData.content!), 'it is stored by their place among the signers').toMatchObject({ signers: [identity, sam], withdrawn: [null, time] })
    expect(contractOf(changed({ withdrawn: [null, time, time] })).withdrawn).toEqual({ [sam]: time })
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
    ['it does not say who withdrew, and when', changed({ withdrawn: null })],
    ['it does not say who withdrew, and when', changed({ withdrawn: ['yesterday'] })],
    ['its reminder is not a time', changed({ reminded: 'yesterday' })],
    ['it does not say when it was cancelled, or with what message', changed({ cancelled: null })],
    ['it does not say when it was cancelled, or with what message', changed({ cancelled: { time: 'now', message: '' } })],
    ['it does not say when it was cancelled, or with what message', changed({ cancelled: { time: '2026-12-29T12:00:00Z' } })],
    ['its content lists no files', changed({ files: [] })],
    ['its content lists something that is not a file', changed({ files: [{ key: 'file0001', name: 'a' }] })],
    ['it has no envelope', stored(content, ['file0001', 'file0002'])],
    ['its content does not say who signs', changed({ signers: [sam, 'moc.\u202Eoduolc.uoytod'] })],
    ['it names 5000 signers, and a contract takes 20 at most', changed({ signers: Array.from({ length: 5000 }, (_, i) => `s${i}.example.com`) })],
    ['it names 6 documents, and a contract takes 5 at most', changed({ files: Array.from({ length: 6 }, () => ({ key: 'file0001', ...lease })) })],
    ['its title is longer than 100 characters', changed({ title: 'a'.repeat(101) })],
    ['its message is longer than 1000 characters', changed({ message: 'a'.repeat(1001) })],
    ['its message is longer than 1000 characters', changed({ cancelled: { time: '2026-12-29T12:00:00Z', message: 'a'.repeat(1001) } })],
    ['the names in it are longer than a contract takes', changed({ files: [{ key: 'file0001', ...lease, name: 'a'.repeat(8000) }] })],
  ])('is one that cannot be read, from whoever sent it, when %s', (why, file) => {
    const fails = /at most|longer/.test(why) ? 'too large' : 'broken'

    expect(contractOf(file)).toEqual({
      fileId: 'a-file-id',
      uniqueId: 'a-unique-id',
      versionTag: 'a-version-tag',
      created: 1_800_000_000_000,
      from: sam,
      title: 'A contract that cannot be shown',
      message: '',
      signers: [],
      signed: [],
      files: [],
      unreadable: { fails, why: `What came cannot be read as a contract: ${why}.` },
      header: file,
    })
  })
})

describe('the size of the content', () => {
  const { title, message, deadline, signers } = about
  const unsigned = { title, message, deadline, signers }
  const files = [lease]

  it('fits up to the 10,240 characters the identity takes, encrypted and as base64, when everybody has withdrawn and signed again and it is cancelled at length', () => {
    const time = '2026-12-29T12:00:00Z'
    const cancelled = { time, message: '你'.repeat(1000) }
    const withMessage = (text: string) => ({
      ...unsigned,
      message: text,
      signed: signers,
      withdrawn: signers.map(() => time),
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
