import { openClientLockedKeyHeader, uploadFile } from '@homebase-id/js-lib/core'
import { base64ToUint8Array, cbcDecrypt, uint8ArrayToBase64 } from '@homebase-id/js-lib/helpers'
import { concatBytes } from '@noble/hashes/utils.js'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { checkSigning } from '../check/checkSigning'
import { readSignedEnvelope } from '../envelope'
import { hex, signerWithANewKey } from '../envelope/testSupport'
import { signAndStore } from '../sign/signFiles'
import { envelopeAsJson } from '../sign/signText'
import { listSignings, signingReader, storeSigning } from './drive'
import { encryptPayload, pieceLength, type EncryptedPayload } from './encryptPayload'
import { signedInBrowser } from './fakeIdentity'
import { readPlainPieces } from './readPayload'
import { failureInWords, NoDriveKey } from './refusal'
import { signingUpload } from './storedSigning'
import { annex, bytesOfLength, contract, identity, opened, print, theFiles } from './testSupport'

// The app's calls to its drive, through js-lib as it is, to an identity that does what odin-core was read to do,
// from a browser that signed in to it

const driveId = '7221a4fde6ed4ca59a5a9ba3ae24de33'

const signedAndStored = async (server: Awaited<ReturnType<typeof signedInBrowser>>, files = theFiles()) => {
  const signer = await signerWithANewKey(identity)
  const signed = await signAndStore(files, signer, (upload) => storeSigning(server.client, upload))
  return { signer, signed }
}

// A signing of one small file, made by hand
const aSmallUpload = async (changed = (payload: EncryptedPayload) => payload) => {
  const fileKey = new Uint8Array(16).fill(3)
  const payload = await encryptPayload(new Blob(['a']), fileKey, 'application/octet-stream')
  const envelope = await encryptPayload(new Blob(['{}']), fileKey, 'application/json')
  return signingUpload(fileKey, [{ file: { name: 'a.txt', size: 1, type: 'text/plain' }, payload: changed(payload) }], envelope)
}

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('storing a signing', () => {
  it("is one upload to the app's drive, which the identity takes: every payload's hash is that of the bytes sent", async () => {
    const server = await signedInBrowser()

    await signedAndStored(server)

    expect(server.asked).toEqual([`POST /api/v2/drives/${driveId}/files`])
    expect(server.files.length).toBe(1)
    expect([...server.files[0].payloads.keys()]).toEqual(['file0001', 'file0002', 'envelope'])
  })

  it('sends for every payload a descriptor with its key, type, IV and whole hash, as the identity reads them', async () => {
    const server = await signedInBrowser()

    await signedAndStored(server)

    const descriptors = server.files[0].descriptors
    expect(descriptors.map((one) => [one.payloadKey, one.contentType])).toEqual([
      ['file0001', 'application/octet-stream'],
      ['file0002', 'application/octet-stream'],
      ['envelope', 'application/json'],
    ])
    for (const one of descriptors) {
      expect(base64ToUint8Array(one.iv).length, one.payloadKey).toBe(16)
      expect(one.hash?.algorithm, one.payloadKey).toBe('blake3')
      expect(base64ToUint8Array(one.hash!.storedHash).length, one.payloadKey).toBe(32)
      expect(base64ToUint8Array(one.hash!.contentHash).length, one.payloadKey).toBe(48)
    }
  })

  it('sends the bytes as they were encrypted here: the key of the file opens every payload with its IV', async () => {
    const server = await signedInBrowser()

    const { signed } = await signedAndStored(server)

    const { descriptors, payloads, keyHeader } = server.files[0]
    const { aesKey: fileKey } = await openClientLockedKeyHeader(keyHeader, { driveKey: server.driveKey })
    const sent = (key: string) =>
      opened({ payload: new Blob([payloads.get(key)!]), iv: base64ToUint8Array(descriptors.find((one) => one.payloadKey === key)!.iv) }, fileKey)
    expect(print(await sent('file0001'))).toBe(print(contract))
    expect(print(await sent('file0002'))).toBe(print(annex))
    expect(new TextDecoder().decode(await sent('envelope'))).toBe(envelopeAsJson(signed))
  })

  it('locks the key of the file with the key of the drive: the identity is sent no key of the file that its shared secret opens', async () => {
    const server = await signedInBrowser()
    const upload = await aSmallUpload()

    await storeSigning(server.client, upload)

    const { keyHeader, sentInTheClear, openedWithTheSharedSecret } = server.files[0]
    expect(keyHeader.type, 'the type of a key header locked with the key of a zero-knowledge drive').toBe(13)
    const withTheDriveKey = await openClientLockedKeyHeader(keyHeader, { driveKey: server.driveKey })
    expect(hex(withTheDriveKey.aesKey)).toBe(hex(upload.fileKey))

    // Opened with the wrong key it fails on its padding, or gives other bytes
    const withTheSharedSecret = await cbcDecrypt(base64ToUint8Array(keyHeader.encryptedAesKey), base64ToUint8Array(keyHeader.iv), server.sharedSecret).catch(
      () => new Uint8Array(),
    )
    expect(hex(withTheSharedSecret)).not.toContain(hex(upload.fileKey))
    for (const read of [sentInTheClear, openedWithTheSharedSecret]) expect(read).not.toContain(uint8ArrayToBase64(upload.fileKey))
  })

  it('is refused by the identity when the key of the file comes locked with the shared secret, as for a drive it can open', async () => {
    const server = await signedInBrowser()
    // What js-lib does for a drive it does not know as zero knowledge
    server.kept.delete('zk-drives')
    const { fileKey, metadata, payloads } = await aSmallUpload()

    const drive = { alias: driveId, type: '2f058abdb8b24bde80ef5e21a521f2ed' }
    const refused = await uploadFile(server.client, { storageOptions: { drive } }, metadata, payloads, undefined, true, undefined, {
      aesKey: fileKey,
    }).catch((e) => e)

    expect(failureInWords('Not stored', identity, refused)).toBe(
      'Not stored. frodo.dotyou.cloud refused: A zero-knowledge drive takes only key headers locked with its own key (400)',
    )
    expect(server.files).toEqual([])
  })

  it('sends no name, size or type of a file where the identity can read it, and keeps the file for the owner alone', async () => {
    const server = await signedInBrowser()

    await signedAndStored(server)

    const { sentInTheClear, content, accessControlList } = server.files[0]
    for (const secret of ['Contract', 'annex', 'pdf', 'text/plain', String(contract.length)]) expect(sentInTheClear).not.toContain(secret)
    expect(content, 'the content is not sent as JSON').not.toContain('files')
    expect(accessControlList).toEqual({ requiredSecurityGroup: 'owner' })
  })

  it('fails with the refusal of the identity, which the screen shows as a plain line', async () => {
    const server = await signedInBrowser()
    server.refuseWith(403, 'The app has no access to the drive')

    const refused = await signedAndStored(server).catch((e) => e)

    expect(failureInWords('Could not store the files', identity, refused)).toBe(
      'Could not store the files. frodo.dotyou.cloud refused: The app has no access to the drive (403)',
    )
    expect(server.files).toEqual([])
  })

  it('is refused by an identity that checks the hashes when a payload is not what its hash says', async () => {
    const server = await signedInBrowser()
    const upload = await aSmallUpload((payload) => ({ ...payload, encrypted: new Blob([new Uint8Array(32)]) }))

    const refused = await storeSigning(server.client, upload).catch((e) => e)

    expect(failureInWords('Could not store the files', identity, refused)).toBe(
      'Could not store the files. frodo.dotyou.cloud refused: PayloadHashMismatch (400)',
    )
  })
})

describe('the signings in the drive', () => {
  it('are listed newest first, each with when it was stored and the name, size and type of its files', async () => {
    const server = await signedInBrowser()
    await signedAndStored(server)
    await signedAndStored(server, [new File([], 'empty.bin')])

    const signings = await listSignings(server.client)

    expect(signings).toEqual([
      {
        fileId: server.files[1].fileId,
        created: 1_800_000_000_001,
        files: [{ key: 'file0001', name: 'empty.bin', size: 0, type: '', storedLength: 16 }],
        header: expect.objectContaining({ fileId: server.files[1].fileId }),
      },
      {
        fileId: server.files[0].fileId,
        created: 1_800_000_000_000,
        files: [
          { key: 'file0001', name: 'Contract with Sam.pdf', size: contract.length, type: 'application/pdf', storedLength: contract.length + 15 },
          { key: 'file0002', name: 'annex.txt', size: annex.length, type: 'text/plain', storedLength: 32 },
        ],
        header: expect.objectContaining({ fileId: server.files[0].fileId }),
      },
    ])
  })

  it('come each with the header of the file: its key as it is stored, and the IV of every payload', async () => {
    const server = await signedInBrowser()
    await signedAndStored(server)

    const [{ header }] = await listSignings(server.client)

    const { keyHeader, descriptors } = server.files[0]
    expect(header.sharedSecretEncryptedKeyHeader).toEqual({ ...keyHeader, type: 'zkDrive' })
    expect(header.fileMetadata.payloads?.map((payload) => [payload.key, payload.iv])).toEqual(descriptors.map((one) => [one.payloadKey, one.iv]))
  })

  it('are none in a drive that holds nothing', async () => {
    expect(await listSignings((await signedInBrowser()).client)).toEqual([])
  })

  it('are all listed when there are more than one answer holds', async () => {
    const server = await signedInBrowser()
    const upload = await aSmallUpload()
    for (let i = 0; i < 101; i++) await storeSigning(server.client, upload)
    server.asked.length = 0

    const signings = await listSignings(server.client)

    expect(signings.map((signing) => signing.fileId)).toEqual(server.files.map((file) => file.fileId).reverse())
    expect(server.asked.length, 'two answers of 100 at most').toBe(2)
  })

  it('fail to be listed with the refusal of the identity', async () => {
    const server = await signedInBrowser()
    server.refuseWith(403, 'The app has no access to the drive')

    const refused = await listSignings(server.client).catch((e) => e)

    expect(failureInWords('Could not list your signed files', identity, refused)).toBe(
      'Could not list your signed files. frodo.dotyou.cloud refused: The app has no access to the drive (403)',
    )
  })
})

describe('reading a signing back', () => {
  // Through js-lib's ranged read: nothing, the server's test length, a piece less its padding, a piece, pieces and a rest
  it.each([0, 5, 16, 1025, pieceLength - 16, pieceLength - 1, pieceLength, pieceLength + 1, 2 * pieceLength + 1025])(
    'gives the %i plain bytes of a file exactly, read in ranges',
    async (length) => {
      const server = await signedInBrowser()
      const plain = bytesOfLength(length)
      await signedAndStored(server, [new File([plain], 'a.bin')])
      const [signing] = await listSignings(server.client)
      server.asked.length = 0

      const pieces: Uint8Array[] = []
      await readPlainPieces(signing.files[0].storedLength, signingReader(server.client, signing).rangeOf('file0001'), (piece) =>
        pieces.push(piece),
      )

      expect(print(concatBytes(...pieces))).toBe(print(plain))
      expect(server.asked.length, 'one request for each piece of the stored bytes').toBe(Math.ceil((length + 1) / pieceLength))
      for (const asked of server.asked) expect(asked).toMatch(/\/payload\/file0001\/\d+\/\d+$/)
    },
  )

  it('asks the identity for a piece and a block on either side of it at a time, and never for the header of the file', async () => {
    const server = await signedInBrowser()
    await signedAndStored(server)
    const [signing] = await listSignings(server.client)
    server.asked.length = 0

    await readPlainPieces(signing.files[0].storedLength, signingReader(server.client, signing).rangeOf('file0001'), () => {})

    const route = `GET /api/v2/drives/${driveId}/files/${signing.fileId}/payload/file0001`
    expect(server.asked).toEqual([
      `${route}/0/${pieceLength + 16}`,
      `${route}/${pieceLength - 16}/${pieceLength + 32}`,
      `${route}/${2 * pieceLength - 16}/${1040 + 32}`,
    ])
  })

  it('gives a range that reaches the end of the stored bytes up to where the content ends, without the padding', async () => {
    const server = await signedInBrowser()
    const plain = bytesOfLength(1025)
    await signedAndStored(server, [new File([plain], 'a.bin'), new File([bytesOfLength(16)], 'b.bin')])
    const [signing] = await listSignings(server.client)
    const reader = signingReader(server.client, signing)

    expect(signing.files.map((file) => file.storedLength)).toEqual([1040, 32])
    expect(print(await reader.rangeOf('file0001')(0, 1040)), 'the whole of it').toBe(print(plain))
    expect(print(await reader.rangeOf('file0001')(1000, 1040)), 'its end').toBe(print(plain.subarray(1000)))
    expect(print(await reader.rangeOf('file0001')(1024, 1040)), 'its last block').toBe(print(plain.subarray(1024)))
    expect(print(await reader.rangeOf('file0001')(100, 200)), 'a range inside it').toBe(print(plain.subarray(100, 200)))
    expect((await reader.rangeOf('file0002')(16, 32)).length, 'a block that is only padding').toBe(0)
  })

  it('gives the envelope as it was stored', async () => {
    const server = await signedInBrowser()
    const { signed } = await signedAndStored(server)
    const [signing] = await listSignings(server.client)

    server.asked.length = 0

    const json = new TextDecoder().decode(await signingReader(server.client, signing).envelope())

    expect(json).toBe(envelopeAsJson(signed))
    expect(await readSignedEnvelope(json)).toEqual(signed)
    expect(server.asked, 'the payload alone: the header is the one the list gave').toEqual([
      `GET /api/v2/drives/${driveId}/files/${signing.fileId}/payload/envelope`,
    ])
  })

  it('fails when the identity does not give a payload', async () => {
    const server = await signedInBrowser()
    await signedAndStored(server)
    const [signing] = await listSignings(server.client)

    await expect(signingReader(server.client, signing).rangeOf('file0009')(0, 16)).rejects.toThrow(
      `Nothing for the payload file0009 of the file ${signing.fileId}`,
    )
    await expect(signingReader(server.client, { ...signing, fileId: crypto.randomUUID() }).envelope()).rejects.toThrow('Nothing for the payload envelope')
  })
})

describe('signed and stored, then listed and checked', () => {
  it('says of each file that it is what the envelope holds, and that the envelope is intact, signed with the published key', async () => {
    const server = await signedInBrowser()
    const { signer } = await signedAndStored(server)
    const [signing] = await listSignings(server.client)

    const check = await checkSigning(signing, signingReader(server.client, signing), async () => signer.publicKeyJwk)

    expect(check.files).toEqual([
      { name: 'Contract with Sam.pdf', answer: 'held' },
      { name: 'annex.txt', answer: 'held' },
    ])
    expect(check.envelope).toMatchObject({ read: true, intact: true, signatures: [{ identity, key: { is: 'published' } }] })
  })

  it('says a file is not what the envelope holds when the identity gives other bytes for it', async () => {
    const server = await signedInBrowser()
    const { signer } = await signedAndStored(server)
    const [signing] = await listSignings(server.client)
    const stored = server.files[0].payloads.get('file0002')!
    stored[3] ^= 1

    const check = await checkSigning(signing, signingReader(server.client, signing), async () => signer.publicKeyJwk)

    expect(check.files.map((file) => file.answer)).toEqual(['held', 'not held'])
  })
})

describe('a browser that does not hold the key of the drive', () => {
  const line = (asked: string) => `${asked}. This browser does not hold the key to your signed files. Sign out and sign in again.`
  type Kept = Map<string, string>

  it.each([
    ['fetched no keys of its drives at the sign-in', (kept: Kept) => kept.delete('zk-drives')],
    ['was given no copy of the key for the app', (kept: Kept) => kept.set('zk-drives', kept.get('zk-drives')!.replace('zkAppKeyEncryptedStorageKey', 'none'))],
    ['no longer keeps the key of the app', (kept: Kept) => kept.delete('zk-app-key')],
    ['keeps a key of the app that does not open the copy', (kept: Kept) => kept.set('zk-app-key', uint8ArrayToBase64(new Uint8Array(16).fill(9)))],
  ])('stores, lists and reads nothing, asks the identity for nothing, and says to sign out and in again, when it %s', async (_, change) => {
    const server = await signedInBrowser()
    await signedAndStored(server)
    const [signing] = await listSignings(server.client)
    change(server.kept)
    server.asked.length = 0

    const stored = await storeSigning(server.client, await aSmallUpload()).catch((e) => e)
    const listed = await listSignings(server.client).catch((e) => e)
    const envelope = await signingReader(server.client, signing).envelope().catch((e) => e)
    const range = await signingReader(server.client, signing).rangeOf('file0001')(0, 16).catch((e) => e)

    for (const failed of [stored, listed, envelope, range]) expect(failed).toBeInstanceOf(NoDriveKey)
    expect(failureInWords('Not stored', identity, stored)).toBe(line('Not stored'))
    expect(failureInWords('Could not list your signed files', identity, listed)).toBe(line('Could not list your signed files'))
    expect(failureInWords('Could not check these files', identity, envelope)).toBe(line('Could not check these files'))
    expect(server.asked).toEqual([])
    expect(server.files.length).toBe(1)
  })
})
