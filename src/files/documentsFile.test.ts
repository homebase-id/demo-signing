import type { HomebaseFile } from '@homebase-id/js-lib/core'
import { describe, expect, it } from 'vitest'
import { documentsAmong, documentsUpload, payloadKeyOf } from './documentsFile'
import type { EncryptedPayload } from './encryptPayload'
import { identity, sam } from './testSupport'

const encrypted = (mark: number): EncryptedPayload => ({
  encrypted: new Blob([new Uint8Array(16).fill(mark)], { type: 'application/octet-stream' }),
  iv: new Uint8Array(16).fill(mark),
  hash: { algorithm: 'blake3', storedHash: new Uint8Array(32).fill(mark), contentHash: new Uint8Array(48).fill(mark) },
})

describe('the payload keys of the documents', () => {
  it('are file0001 to file0005, each 8 to 10 characters as the identity wants', () => {
    const keys = [0, 1, 2, 3, 4].map(payloadKeyOf)

    expect(keys).toEqual(['file0001', 'file0002', 'file0003', 'file0004', 'file0005'])
    for (const key of keys) expect(key).toMatch(/^[a-z0-9_]{8,10}$/)
  })
})

describe('the documents as they are uploaded', () => {
  const fileKey = new Uint8Array(16).fill(1)
  const upload = documentsUpload(fileKey, 'the-id-of-the-contract', [encrypted(1), encrypted(2)])

  it('are one file with a payload for each, in their order, handed over as already encrypted, with its own IV and its hash', () => {
    const payloadOf = (key: string, mark: number) => {
      const { encrypted: payload, iv, hash } = encrypted(mark)
      return { key, payload, skipEncryption: true, iv, hash }
    }

    expect(upload.payloads).toEqual([payloadOf('file0001', 1), payloadOf('file0002', 2)])
    expect(upload.payloads.map(({ payload }) => payload.type)).toEqual(['application/octet-stream', 'application/octet-stream'])
    expect(upload.fileKey, 'the key they were encrypted with goes to js-lib').toBe(fileKey)
  })

  it("have a file type and a unique id of their own and the contract's id as their group, and say nothing; they are for the owner of a copy alone", () => {
    expect(upload.metadata).toEqual({
      allowDistribution: true,
      isEncrypted: true,
      accessControlList: { requiredSecurityGroup: 'owner' },
      appData: { fileType: 4103, groupId: 'the-id-of-the-contract', uniqueId: expect.stringMatching(/^[0-9a-f-]{36}$/) },
    })
  })
})

describe('the documents of a contract, among the files that name it', () => {
  const lease = { key: 'file0001', name: 'lease.pdf', size: 1025, type: 'application/pdf' }
  const annex = { key: 'file0002', name: 'annex.txt', size: 0, type: 'text/plain' }
  const contract = { from: identity, files: [lease, annex] }
  const file = (fileId: string, from: string, keys = ['file0001', 'file0002']) =>
    ({
      fileId,
      fileMetadata: { senderOdinId: from, payloads: keys.map((key, i) => ({ key, bytesWritten: 16 * (i + 1) })) },
    }) as unknown as HomebaseFile

  it('are the file of the identity that sent the contract, with the names the contract gives them and the length each is stored in', () => {
    const theirs = file('theirs', identity)

    expect(documentsAmong([theirs], contract)).toEqual({
      fileId: 'theirs',
      files: [
        { ...lease, storedLength: 16 },
        { ...annex, storedLength: 32 },
      ],
      header: theirs,
    })
  })

  it('have not come when there is none, or only one that somebody else left', () => {
    expect(documentsAmong([], contract)).toBeUndefined()
    expect(documentsAmong([file('forged', sam)], contract)).toBeUndefined()
  })

  it('are never those of somebody else, whenever these came; and of two of the sender the first', () => {
    const files = [file('forged later', sam), file('the second', identity), file('the first', identity), file('forged before', sam)]

    expect(documentsAmong(files, contract)?.fileId).toBe('the first')
  })

  it('are without one that did not come with the others', () => {
    expect(documentsAmong([file('theirs', identity, ['file0001'])], contract)?.files.map((one) => one.name)).toEqual(['lease.pdf'])
  })
})
