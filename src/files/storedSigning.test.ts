import type { HomebaseFile } from '@homebase-id/js-lib/core'
import { describe, expect, it } from 'vitest'
import type { EncryptedPayload } from './encryptPayload'
import { envelopeKey, payloadKeyOf, signingOf, signingUpload } from './storedSigning'

const fileKey = new Uint8Array(16).fill(1)
const encrypted = (mark: number, type = 'application/octet-stream'): EncryptedPayload => ({
  encrypted: new Blob([new Uint8Array(16).fill(mark)], { type }),
  iv: new Uint8Array(16).fill(mark),
  hash: { algorithm: 'blake3', storedHash: new Uint8Array(32).fill(mark), contentHash: new Uint8Array(48).fill(mark) },
})
const contract = { name: 'Contract with Sam.pdf', size: 1025, type: 'application/pdf' }
const annex = { name: 'annex.txt', size: 0, type: 'text/plain' }

describe('the payload keys of a signing', () => {
  it('are file0001 to file0005 and envelope, each 8 to 10 characters as the identity wants', () => {
    const keys = [0, 1, 2, 3, 4].map(payloadKeyOf)

    expect(keys).toEqual(['file0001', 'file0002', 'file0003', 'file0004', 'file0005'])
    expect(envelopeKey).toBe('envelope')
    for (const key of [...keys, envelopeKey]) expect(key).toMatch(/^[a-z0-9_]{8,10}$/)
  })
})

describe('the upload of a signing', () => {
  const upload = signingUpload(
    fileKey,
    [
      { file: contract, payload: encrypted(1) },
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

  it('keeps the names, sizes and types in the content, which is encrypted, and nowhere in the payloads', () => {
    expect(upload.metadata.isEncrypted).toBe(true)
    expect(JSON.parse(upload.metadata.appData.content!)).toEqual({
      files: [
        { key: 'file0001', ...contract },
        { key: 'file0002', ...annex },
      ],
    })
    for (const payload of upload.payloads) {
      expect(Object.keys(payload).sort(), payload.key).toEqual(['hash', 'iv', 'key', 'payload', 'skipEncryption'])
      expect(payload.payload.type).toBe(payload.key === 'envelope' ? 'application/json' : 'application/octet-stream')
    }
  })

  it("is the owner's alone, and is sent to nobody", () => {
    expect(upload.metadata.accessControlList).toEqual({ requiredSecurityGroup: 'owner' })
    expect(upload.metadata.allowDistribution).toBe(false)
  })
})

describe('a signing read from the drive', () => {
  const stored = (content: string, keys = ['file0001', 'file0002', 'envelope']) =>
    ({
      fileId: 'a-file-id',
      fileMetadata: {
        created: 1_800_000_000_000,
        appData: { content },
        payloads: keys.map((key, i) => ({ key, bytesWritten: 16 * (i + 1) })),
      },
    }) as unknown as HomebaseFile
  const content = JSON.stringify({ files: [{ key: 'file0001', ...contract }, { key: 'file0002', ...annex }] })

  it('is when it was stored and its files: name, size and type from the content, the stored length from the payload', () => {
    const file = stored(content)

    const signing = signingOf(file)

    expect(signing).toEqual({
      fileId: 'a-file-id',
      created: 1_800_000_000_000,
      files: [
        { key: 'file0001', ...contract, storedLength: 16 },
        { key: 'file0002', ...annex, storedLength: 32 },
      ],
      header: file,
    })
    expect(signing.header, 'the file as it was given, for js-lib to open a payload with').toBe(file)
  })

  it.each([
    ['its content is not JSON', stored('not json')],
    ['its content lists no files', stored('{"files":[]}')],
    ['its content lists no files', stored('null')],
    ['its content lists something that is not a file', stored('{"files":[{"key":"file0001","name":"a"}]}')],
    ['it has no payload file0002', stored(content, ['file0001', 'envelope'])],
    ['it has no envelope', stored(content, ['file0001', 'file0002'])],
  ])('is refused, and why is said, when %s', (why, file) => {
    expect(() => signingOf(file)).toThrow(`The file a-file-id is not a signing: ${why}`)
  })
})
