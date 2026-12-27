import { base64ToUint8Array } from '@homebase-id/js-lib/helpers'
import { concatBytes } from '@noble/hashes/utils.js'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { checkSigning } from '../check/checkSigning'
import { readSignedEnvelope } from '../envelope'
import { signerWithANewKey } from '../envelope/testSupport'
import { signAndStore } from '../sign/signFiles'
import { envelopeAsJson } from '../sign/signText'
import { listSignings, signingReader, storeSigning } from './drive'
import { encryptPayload, pieceLength, type EncryptedPayload } from './encryptPayload'
import { fakeIdentity } from './fakeIdentity'
import { readPlainPieces } from './readPayload'
import { failureInWords } from './refusal'
import { signingUpload } from './storedSigning'
import { annex, bytesOfLength, contract, identity, opened, print, theFiles } from './testSupport'

// The app's calls to its drive, through js-lib as it is, to an identity that does what odin-core was read to do

const driveId = '7221a4fde6ed4ca59a5a9ba3ae24de33'

const signedAndStored = async (server: ReturnType<typeof fakeIdentity>, files = theFiles()) => {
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
    const server = fakeIdentity()

    await signedAndStored(server)

    expect(server.asked).toEqual([`POST /api/v2/drives/${driveId}/files`])
    expect(server.files.length).toBe(1)
    expect([...server.files[0].payloads.keys()]).toEqual(['file0001', 'file0002', 'envelope'])
  })

  it('sends for every payload a descriptor with its key, type, IV and whole hash, as the identity reads them', async () => {
    const server = fakeIdentity()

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
    const server = fakeIdentity()

    const { signed } = await signedAndStored(server)

    const { descriptors, payloads, fileKey } = server.files[0]
    const sent = (key: string) =>
      opened({ payload: new Blob([payloads.get(key)!]), iv: base64ToUint8Array(descriptors.find((one) => one.payloadKey === key)!.iv) }, fileKey)
    expect(print(await sent('file0001'))).toBe(print(contract))
    expect(print(await sent('file0002'))).toBe(print(annex))
    expect(new TextDecoder().decode(await sent('envelope'))).toBe(envelopeAsJson(signed))
  })

  it('sends no name, size or type of a file where the identity can read it, and keeps the file for the owner alone', async () => {
    const server = fakeIdentity()

    await signedAndStored(server)

    const { sentInTheClear, content, accessControlList } = server.files[0]
    for (const secret of ['Contract', 'annex', 'pdf', 'text/plain', String(contract.length)]) expect(sentInTheClear).not.toContain(secret)
    expect(content, 'the content is not sent as JSON').not.toContain('files')
    expect(accessControlList).toEqual({ requiredSecurityGroup: 'owner' })
  })

  it('fails with the refusal of the identity, which the screen shows as a plain line', async () => {
    const server = fakeIdentity()
    server.refuseWith(403, 'The app has no access to the drive')

    const refused = await signedAndStored(server).catch((e) => e)

    expect(failureInWords('Could not store the files', identity, refused)).toBe(
      'Could not store the files. frodo.dotyou.cloud refused: The app has no access to the drive (403)',
    )
    expect(server.files).toEqual([])
  })

  it('is refused by an identity that checks the hashes when a payload is not what its hash says', async () => {
    const server = fakeIdentity()
    const upload = await aSmallUpload((payload) => ({ ...payload, encrypted: new Blob([new Uint8Array(32)]) }))

    const refused = await storeSigning(server.client, upload).catch((e) => e)

    expect(failureInWords('Could not store the files', identity, refused)).toBe(
      'Could not store the files. frodo.dotyou.cloud refused: PayloadHashMismatch (400)',
    )
  })
})

describe('the signings in the drive', () => {
  it('are listed newest first, each with when it was stored and the name, size and type of its files', async () => {
    const server = fakeIdentity()
    await signedAndStored(server)
    await signedAndStored(server, [new File([], 'empty.bin')])

    const signings = await listSignings(server.client)

    expect(signings).toEqual([
      {
        fileId: server.files[1].fileId,
        created: 1_800_000_000_001,
        files: [{ key: 'file0001', name: 'empty.bin', size: 0, type: '', storedLength: 16 }],
      },
      {
        fileId: server.files[0].fileId,
        created: 1_800_000_000_000,
        files: [
          { key: 'file0001', name: 'Contract with Sam.pdf', size: contract.length, type: 'application/pdf', storedLength: contract.length + 15 },
          { key: 'file0002', name: 'annex.txt', size: annex.length, type: 'text/plain', storedLength: 32 },
        ],
      },
    ])
  })

  it('are none in a drive that holds nothing', async () => {
    expect(await listSignings(fakeIdentity().client)).toEqual([])
  })

  it('are all listed when there are more than one answer holds', async () => {
    const server = fakeIdentity()
    const upload = await aSmallUpload()
    for (let i = 0; i < 101; i++) await storeSigning(server.client, upload)
    server.asked.length = 0

    const signings = await listSignings(server.client)

    expect(signings.map((signing) => signing.fileId)).toEqual(server.files.map((file) => file.fileId).reverse())
    expect(server.asked.length, 'two answers of 100 at most').toBe(2)
  })

  it('fail to be listed with the refusal of the identity', async () => {
    const server = fakeIdentity()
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
      const server = fakeIdentity()
      const plain = bytesOfLength(length)
      await signedAndStored(server, [new File([plain], 'a.bin')])
      const [signing] = await listSignings(server.client)
      server.asked.length = 0

      const pieces: Uint8Array[] = []
      await readPlainPieces(signing.files[0].storedLength, signingReader(server.client, signing.fileId).rangeOf('file0001'), (piece) =>
        pieces.push(piece),
      )

      expect(print(concatBytes(...pieces))).toBe(print(plain))
      expect(server.asked.length, 'one request for each piece of the stored bytes').toBe(Math.ceil((length + 1) / pieceLength))
      for (const asked of server.asked) expect(asked).toMatch(/\/payload\/file0001\/\d+\/\d+$/)
    },
  )

  it('asks the identity for no more than a piece and the block before it at a time', async () => {
    const server = fakeIdentity()
    await signedAndStored(server)
    const [signing] = await listSignings(server.client)
    server.asked.length = 0

    await readPlainPieces(signing.files[0].storedLength, signingReader(server.client, signing.fileId).rangeOf('file0001'), () => {})

    const route = `GET /api/v2/drives/${driveId}/files/${signing.fileId}/payload/file0001`
    expect(server.asked).toEqual([
      `${route}/0/${pieceLength}`,
      `${route}/${pieceLength - 16}/${pieceLength + 16}`,
      `${route}/${2 * pieceLength - 16}/${1040 + 16}`,
    ])
  })

  it('gives the envelope as it was stored', async () => {
    const server = fakeIdentity()
    const { signed } = await signedAndStored(server)
    const [signing] = await listSignings(server.client)

    const json = new TextDecoder().decode(await signingReader(server.client, signing.fileId).envelope())

    expect(json).toBe(envelopeAsJson(signed))
    expect(await readSignedEnvelope(json)).toEqual(signed)
  })

  it('fails when the identity does not give a payload', async () => {
    const server = fakeIdentity()
    await signedAndStored(server)
    const [signing] = await listSignings(server.client)

    await expect(signingReader(server.client, signing.fileId).rangeOf('file0009')(0, 16)).rejects.toThrow(
      `Could not read the payload file0009 of the file ${signing.fileId}`,
    )
    await expect(signingReader(server.client, crypto.randomUUID()).envelope()).rejects.toThrow('Could not read the payload envelope')
  })
})

describe('signed and stored, then listed and checked', () => {
  it('says of each file that it is what the envelope holds, and that the envelope is intact, signed with the published key', async () => {
    const server = fakeIdentity()
    const { signer } = await signedAndStored(server)
    const [signing] = await listSignings(server.client)

    const check = await checkSigning(signing, signingReader(server.client, signing.fileId), async () => signer.publicKeyJwk)

    expect(check.files).toEqual([
      { name: 'Contract with Sam.pdf', answer: 'held' },
      { name: 'annex.txt', answer: 'held' },
    ])
    expect(check.envelope).toMatchObject({ read: true, intact: true, signatures: [{ identity, key: { is: 'published' } }] })
  })

  it('says a file is not what the envelope holds when the identity gives other bytes for it', async () => {
    const server = fakeIdentity()
    const { signer } = await signedAndStored(server)
    const [signing] = await listSignings(server.client)
    const stored = server.files[0].payloads.get('file0002')!
    stored[3] ^= 1

    const check = await checkSigning(signing, signingReader(server.client, signing.fileId), async () => signer.publicKeyJwk)

    expect(check.files.map((file) => file.answer)).toEqual(['held', 'not held'])
  })
})
