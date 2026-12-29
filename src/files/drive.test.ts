import { createExportedEccPair } from '@homebase-id/js-lib/auth'
import { openClientLockedKeyHeader, uploadFile } from '@homebase-id/js-lib/core'
import { base64ToUint8Array, uint8ArrayToBase64 } from '@homebase-id/js-lib/helpers'
import { concatBytes } from '@noble/hashes/utils.js'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { checkContract } from '../check/checkContract'
import { openContract } from '../contracts/openContract'
import { signAndSend, type NewContract } from '../contracts/signAndSend'
import { readSignedEnvelope, signEnvelope } from '../envelope'
import { hex, signerWithANewKey } from '../envelope/testSupport'
import { envelopeAsJson } from '../sign/signText'
import { contractUpload } from './contractFile'
import { changeContract, contractReader, deleteAnswer, drive, listAnswers, listContracts, storeAnswer, storeContract, type SendTo } from './drive'
import { encryptPayload, pieceLength, type EncryptedPayload } from './encryptPayload'
import { readPlainPieces } from './readPayload'
import { ContractChanged, failureInWords, NoDriveKey, NotSent } from './refusal'
import {
  annex,
  bytesOfLength,
  contract,
  envelopeOf,
  identity,
  newContract,
  opened,
  print,
  sam,
  signedInBrowser,
  theFiles,
} from './testSupport'

// The app's calls to its drive, through js-lib as it is, to an identity that does what odin-core was read to do,
// from a browser that signed in to it

const driveId = drive.alias

// By default a contract nobody else is sent
const signedAndStored = async (
  server: Awaited<ReturnType<typeof signedInBrowser>>,
  files = theFiles(),
  change: Partial<NewContract> = {},
  sendTo: SendTo = {},
) => {
  const signer = await signerWithANewKey(identity)
  let signed: Awaited<ReturnType<typeof envelopeOf>> | undefined
  const notSentTo = await signAndSend(newContract({ signers: [identity], files, ...change }), identity, signer, async (upload) => {
    signed = await envelopeOf(upload)
    return storeContract(server.client, upload, sendTo)
  })
  return { signer, signed: signed!, notSentTo }
}

// A contract of one small file, made by hand
const aSmallUpload = async (changed = (payload: EncryptedPayload) => payload) => {
  const fileKey = new Uint8Array(16).fill(3)
  const payload = await encryptPayload(new Blob(['a']), fileKey, 'application/octet-stream')
  const envelope = await encryptPayload(new Blob(['{}']), fileKey, 'application/json')
  const about = { title: 'A', message: '', signers: [identity], signed: [identity] }
  return contractUpload(fileKey, crypto.randomUUID(), about, [{ file: { name: 'a.txt', size: 1, type: 'text/plain' }, payload: changed(payload) }], envelope)
}

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('storing a contract', () => {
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

    await storeContract(server.client, upload, {})

    const { keyHeader, sentInTheClear, openedWithTheSharedSecret } = server.files[0]
    expect(keyHeader.type, 'the type of a key header locked with the key of a zero-knowledge drive').toBe(13)
    const withTheDriveKey = await openClientLockedKeyHeader(keyHeader, { driveKey: server.driveKey })
    expect(hex(withTheDriveKey.aesKey)).toBe(hex(upload.fileKey))

    for (const read of [sentInTheClear, openedWithTheSharedSecret]) expect(read).not.toContain(uint8ArrayToBase64(upload.fileKey))
  })

  it('is refused by the identity when the key of the file comes locked with the shared secret, as for a drive it can open', async () => {
    const server = await signedInBrowser()
    // What js-lib does for a drive it does not know as zero knowledge
    server.kept.delete('zk-drives')
    const { fileKey, metadata, payloads } = await aSmallUpload()

    const refused = await uploadFile(server.client, { storageOptions: { drive } }, metadata, payloads, undefined, true, undefined, {
      aesKey: fileKey,
    }).catch((e) => e)

    expect(failureInWords('Not stored', identity, refused)).toBe(
      'Not stored. frodo.dotyou.cloud refused: A zero-knowledge drive takes only key headers locked with its own key (400)',
    )
    expect(server.files).toEqual([])
  })

  it('sends no title, message, or name, size or type of a file where the identity can read it, and keeps the file for the owner alone', async () => {
    const server = await signedInBrowser()

    await signedAndStored(server)

    const { sentInTheClear, content, accessControlList } = server.files[0]
    for (const secret of ['with Sam', 'Friday', 'annex', 'pdf', 'text/plain', String(contract.length)]) expect(sentInTheClear).not.toContain(secret)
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

    const refused = await storeContract(server.client, upload, {}).catch((e) => e)

    expect(failureInWords('Could not store the files', identity, refused)).toBe(
      'Could not store the files. frodo.dotyou.cloud refused: PayloadHashMismatch (400)',
    )
  })
})

describe('the contracts in the drive', () => {
  it('are listed newest first, each with when it was stored, whom it is from, who signs and has signed, and its files', async () => {
    const server = await signedInBrowser()
    await signedAndStored(server)
    await signedAndStored(server, [new File([], 'empty.bin')])

    const contracts = await listContracts(server.client)

    const about = {
      from: identity,
      title: 'A contract with Sam',
      message: 'Please sign before Friday.',
      deadline: '2026-12-31T22:59:59Z',
      signers: [identity],
      signed: [identity],
    }
    expect(contracts).toEqual([
      {
        fileId: server.files[1].fileId,
        uniqueId: server.files[1].appData.uniqueId,
        versionTag: server.files[1].versionTag,
        created: 1_800_000_000_001,
        ...about,
        files: [{ key: 'file0001', name: 'empty.bin', size: 0, type: '', storedLength: 16 }],
        header: expect.objectContaining({ fileId: server.files[1].fileId }),
      },
      {
        fileId: server.files[0].fileId,
        uniqueId: server.files[0].appData.uniqueId,
        versionTag: server.files[0].versionTag,
        created: 1_800_000_000_000,
        ...about,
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

    const [{ header }] = await listContracts(server.client)

    const { keyHeader, descriptors } = server.files[0]
    expect(header.sharedSecretEncryptedKeyHeader).toEqual({ ...keyHeader, type: 'zkDrive' })
    expect(header.fileMetadata.payloads?.map((payload) => [payload.key, payload.iv])).toEqual(descriptors.map((one) => [one.payloadKey, one.iv]))
  })

  it('are none in a drive that holds nothing', async () => {
    expect(await listContracts((await signedInBrowser()).client)).toEqual([])
  })

  it('are all listed when there are more than one answer holds', async () => {
    const server = await signedInBrowser()
    const upload = await aSmallUpload()
    for (let i = 0; i < 101; i++) await storeContract(server.client, upload, {})
    server.asked.length = 0

    const contracts = await listContracts(server.client)

    expect(contracts.map((one) => one.fileId)).toEqual(server.files.map((file) => file.fileId).reverse())
    expect(server.asked.length, 'two answers of 100 at most').toBe(2)
  })

  it('are listed without a file in the drive that is no contract', async () => {
    const server = await signedInBrowser()
    const warned = vi.spyOn(console, 'warn').mockImplementation(() => {})
    await signedAndStored(server)
    const { fileKey, metadata, payloads } = await aSmallUpload()
    const noContract = { ...metadata, appData: { ...metadata.appData, content: '{"note":"not of this app"}' } }
    await uploadFile(server.client, { storageOptions: { drive } }, noContract, payloads, undefined, true, undefined, { aesKey: fileKey })

    const contracts = await listContracts(server.client)

    expect(server.files).toHaveLength(2)
    expect(contracts.map((one) => one.files.map((file) => file.name))).toEqual([theFiles().map((file) => file.name)])
    expect(warned).toHaveBeenCalledTimes(1)
    expect(String(warned.mock.calls[0][0])).toContain('is no contract: its content has no title or no message')
  })

  it('fail to be listed with the refusal of the identity', async () => {
    const server = await signedInBrowser()
    server.refuseWith(403, 'The app has no access to the drive')

    const refused = await listContracts(server.client).catch((e) => e)

    expect(failureInWords('Could not list your contracts', identity, refused)).toBe(
      'Could not list your contracts. frodo.dotyou.cloud refused: The app has no access to the drive (403)',
    )
  })
})

describe('reading a contract back', () => {
  // Through js-lib's ranged read: nothing, the server's test length, a piece less its padding, a piece, pieces and a rest
  it.each([0, 5, 16, 1025, pieceLength - 16, pieceLength - 1, pieceLength, pieceLength + 1, 2 * pieceLength + 1025])(
    'gives the %i plain bytes of a file exactly, read in ranges',
    async (length) => {
      const server = await signedInBrowser()
      const plain = bytesOfLength(length)
      await signedAndStored(server, [new File([plain], 'a.bin')])
      const [theContract] = await listContracts(server.client)
      server.asked.length = 0

      const pieces: Uint8Array[] = []
      await readPlainPieces(theContract.files[0].storedLength, contractReader(server.client, theContract).rangeOf('file0001'), (piece) =>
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
    const [theContract] = await listContracts(server.client)
    server.asked.length = 0

    await readPlainPieces(theContract.files[0].storedLength, contractReader(server.client, theContract).rangeOf('file0001'), () => {})

    const route = `GET /api/v2/drives/${driveId}/files/${theContract.fileId}/payload/file0001`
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
    const [theContract] = await listContracts(server.client)
    const reader = contractReader(server.client, theContract)

    expect(theContract.files.map((file) => file.storedLength)).toEqual([1040, 32])
    expect(print(await reader.rangeOf('file0001')(0, 1040)), 'the whole of it').toBe(print(plain))
    expect(print(await reader.rangeOf('file0001')(1000, 1040)), 'its end').toBe(print(plain.subarray(1000)))
    expect(print(await reader.rangeOf('file0001')(1024, 1040)), 'its last block').toBe(print(plain.subarray(1024)))
    expect(print(await reader.rangeOf('file0001')(100, 200)), 'a range inside it').toBe(print(plain.subarray(100, 200)))
    expect((await reader.rangeOf('file0002')(16, 32)).length, 'a block that is only padding').toBe(0)
  })

  it('gives the envelope as it was stored', async () => {
    const server = await signedInBrowser()
    const { signed } = await signedAndStored(server)
    const [theContract] = await listContracts(server.client)

    server.asked.length = 0

    const json = new TextDecoder().decode(await contractReader(server.client, theContract).envelope())

    expect(json).toBe(envelopeAsJson(signed))
    expect(await readSignedEnvelope(json)).toEqual(signed)
    expect(server.asked, 'the payload alone: the header is the one the list gave').toEqual([
      `GET /api/v2/drives/${driveId}/files/${theContract.fileId}/payload/envelope`,
    ])
  })

  it('fails when the identity does not give a payload', async () => {
    const server = await signedInBrowser()
    await signedAndStored(server)
    const [theContract] = await listContracts(server.client)

    await expect(contractReader(server.client, theContract).rangeOf('file0009')(0, 16)).rejects.toThrow(
      `Nothing for the payload file0009 of the file ${theContract.fileId}`,
    )
    await expect(contractReader(server.client, { ...theContract, fileId: crypto.randomUUID() }).envelope()).rejects.toThrow('Nothing for the payload envelope')
  })
})

describe('signed and stored, then listed and checked', () => {
  it('says of each file that it is what the envelope holds, and that the envelope is intact, signed with the published key', async () => {
    const server = await signedInBrowser()
    const { signer } = await signedAndStored(server)
    const [theContract] = await listContracts(server.client)

    const check = await checkContract(theContract, contractReader(server.client, theContract), async () => signer.publicKeyJwk)

    expect(check.files).toEqual([
      { name: 'Contract with Sam.pdf', answer: 'held' },
      { name: 'annex.txt', answer: 'held' },
    ])
    expect(check.envelope).toMatchObject({ read: true, intact: true, signatures: [{ identity, key: { is: 'published' } }] })
  })

  it('says a file is not what the envelope holds when the identity gives other bytes for it', async () => {
    const server = await signedInBrowser()
    const { signer } = await signedAndStored(server)
    const [theContract] = await listContracts(server.client)
    const stored = server.files[0].payloads.get('file0002')!
    stored[3] ^= 1

    const check = await checkContract(theContract, contractReader(server.client, theContract), async () => signer.publicKeyJwk)

    expect(check.files.map((file) => file.answer)).toEqual(['held', 'not held'])
  })
})

describe('a browser that does not hold the key of the drive', () => {
  type Kept = Map<string, string>

  it.each([
    ['fetched no keys of its drives at the sign-in', (kept: Kept) => kept.delete('zk-drives')],
    ['was given no copy of the key for the app', (kept: Kept) => kept.set('zk-drives', kept.get('zk-drives')!.replace('zkAppKeyEncryptedStorageKey', 'none'))],
    ['no longer keeps the key of the app', (kept: Kept) => kept.delete('zk-app-key')],
    ['keeps a key of the app that does not open the copy', (kept: Kept) => kept.set('zk-app-key', uint8ArrayToBase64(new Uint8Array(16).fill(9)))],
  ])('stores, lists and reads nothing, and asks the identity for nothing, when it %s', async (_, change) => {
    const server = await signedInBrowser()
    await signedAndStored(server)
    const [theContract] = await listContracts(server.client)
    change(server.kept)
    server.asked.length = 0

    const stored = await storeContract(server.client, await aSmallUpload(), {}).catch((e) => e)
    const listed = await listContracts(server.client).catch((e) => e)
    const envelope = await contractReader(server.client, theContract).envelope().catch((e) => e)
    const range = await contractReader(server.client, theContract).rangeOf('file0001')(0, 16).catch((e) => e)

    for (const failed of [stored, listed, envelope, range]) expect(failed).toBeInstanceOf(NoDriveKey)
    expect(server.asked).toEqual([])
    expect(server.files.length).toBe(1)
  })
})

describe('sending a contract', () => {
  const merry = 'merry.dotyou.cloud'

  it('seals the key of the file for each of the other signers, for their own drive, and queues it for them', async () => {
    const [sams, merrys] = [await createExportedEccPair(), await createExportedEccPair()]
    const server = await signedInBrowser()

    const sendTo = { [sam]: sams.publicKeyJwk, [merry]: merrys.publicKeyJwk }
    const { notSentTo } = await signedAndStored(server, theFiles(), { signers: [identity, sam, merry] }, sendTo)

    expect(notSentTo).toEqual([])
    const { transitOptions, keyHeader, allowDistribution } = server.files[0]
    expect(allowDistribution).toBe(true)
    expect(transitOptions?.recipients).toEqual([sam, merry])
    const { aesKey } = await openClientLockedKeyHeader(keyHeader, { driveKey: server.driveKey })
    const sealedFor = transitOptions!.recipientKeyHeaders
    expect(hex((await openClientLockedKeyHeader(sealedFor[sam], { writeOnlyPrivateKey: sams.privateKeyPkcs8 })).aesKey)).toBe(hex(aesKey))
    expect(hex((await openClientLockedKeyHeader(sealedFor[merry], { writeOnlyPrivateKey: merrys.privateKeyPkcs8 })).aesKey)).toBe(hex(aesKey))
  })

  it('notifies them, and says only who asks for a signature', async () => {
    const server = await signedInBrowser()

    await signedAndStored(server, theFiles(), { signers: [identity, sam] }, { [sam]: (await createExportedEccPair()).publicKeyJwk })

    const { transitOptions, appData } = server.files[0]
    expect(transitOptions?.useAppNotification).toBe(true)
    expect(transitOptions?.appNotificationOptions).toEqual({
      appId: 'c8f1d2a4-6b3e-4f5a-9d7c-2e1f0a9b8c7d',
      typeId: appData.uniqueId,
      tagId: appData.uniqueId,
      silent: false,
      unEncryptedMessage: 'frodo.dotyou.cloud asks for your signature',
    })
  })

  it('names those the identity did not queue it for, and nobody else', async () => {
    const server = await signedInBrowser()
    const { publicKeyJwk } = await createExportedEccPair()
    server.noLongerConnected.push(merry)

    const sendTo = { [sam]: publicKeyJwk, [merry]: publicKeyJwk }
    const { notSentTo } = await signedAndStored(server, theFiles(), { signers: [identity, sam, merry] }, sendTo)

    expect(notSentTo).toEqual([merry])
    expect(server.files.length, 'it is stored all the same').toBe(1)
  })

  it('sends nothing, and notifies nobody, when there are no others', async () => {
    const server = await signedInBrowser()

    const { notSentTo } = await signedAndStored(server)

    expect(notSentTo).toEqual([])
    expect(server.files[0].transitOptions).toBeUndefined()
  })
})

describe('a contract that came from another identity', () => {
  // Frodo signs and sends it, and it lands in the drive of Sam, whose browser this then is
  async function received(files = theFiles()) {
    const sams = createExportedEccPair()
    const frodos = await signedInBrowser()
    const sentTo = { [sam]: (await sams).publicKeyJwk }
    const { signer, signed } = await signedAndStored(frodos, files, { signers: [identity, sam] }, sentTo)
    const server = await signedInBrowser(sam, sams)
    server.receive(frodos.files[0])
    return { server, signer, signed }
  }

  it('is listed, from the identity that sent it, and its files and envelope are read as those of one of their own', async () => {
    const { server, signed } = await received()

    const [theContract] = await listContracts(server.client)

    expect(theContract).toMatchObject({ from: identity, title: 'A contract with Sam', signers: [identity, sam], signed: [identity] })
    const reader = contractReader(server.client, theContract)
    expect(new TextDecoder().decode(await reader.envelope())).toBe(envelopeAsJson(signed))
    const pieces: Uint8Array[] = []
    await readPlainPieces(theContract.files[0].storedLength, reader.rangeOf('file0001'), (piece) => pieces.push(piece))
    expect(print(concatBytes(...pieces))).toBe(print(contract))
  })

  it('opens as a contract to trust, which waits for the reader, and checks out but for that', async () => {
    const { server, signer } = await received()
    const [theContract] = await listContracts(server.client)
    const reader = contractReader(server.client, theContract)

    const opened = await openContract(theContract, reader, sam)
    const check = await checkContract(theContract, reader, async () => signer.publicKeyJwk)

    expect(opened.notTrusted).toBeUndefined()
    expect(opened.signers.filter((one) => !one.signedAt).map((one) => one.identity)).toEqual([sam])
    expect(check.files.map((file) => file.answer)).toEqual(['held', 'held'])
    expect(check.envelope).toMatchObject({ intact: true, complete: false, signatures: [{ identity, key: { is: 'published' } }] })
  })

  it('is left out of the list, and the others are not, when what somebody sent does not open', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { server } = await received()
    const good = server.files[0]
    const frodosOptions = { recipients: [sam], useAppNotification: true, appNotificationOptions: {} }
    const sentWith = (keyHeader: typeof good.keyHeader, content = good.content) =>
      server.receive({
        ...good,
        content,
        appData: { ...good.appData, uniqueId: crypto.randomUUID() },
        transitOptions: { ...frodosOptions, recipientKeyHeaders: { [sam]: keyHeader } },
      })
    sentWith(good.keyHeader, btoa('not what was encrypted'))
    sentWith({ ...good.keyHeader, encryptedAesKey: btoa('no key') })

    const contracts = await listContracts(server.client)

    expect(server.files.length).toBe(3)
    expect(contracts.map((one) => one.fileId)).toEqual([good.fileId])
  })
})

describe('changing a contract', () => {
  const merry = 'merry.dotyou.cloud'

  // Frodo's contract with Sam and Merry, which Sam then signs
  const others = [sam, merry]
  async function changed(change: { sendTo?: (keys: SendTo) => SendTo } = {}) {
    const [sams, merrys] = [createExportedEccPair(), createExportedEccPair()]
    const server = await signedInBrowser()
    const keys = { [sam]: (await sams).publicKeyJwk, [merry]: (await merrys).publicKeyJwk }
    await signedAndStored(server, theFiles(), { signers: [identity, sam, merry] }, keys)
    const before = structuredClone({ ...server.files[0], payloads: undefined })
    const [read] = await listContracts(server.client)
    const envelope = await readSignedEnvelope(await contractReader(server.client, read).envelope())
    const signed = await signEnvelope(envelope, await signerWithANewKey(sam))
    server.asked.length = 0
    const notSentTo = await changeContract(server.client, read, { envelope: signed }, { recipients: others, sendTo: (change.sendTo ?? ((same) => same))(keys) })
    return { server, sams, keys, before, read, signed, notSentTo }
  }

  it('sends the envelope alone, in one request, and the files are read as before', async () => {
    const { server, read, signed } = await changed()

    expect(server.asked).toEqual([`PATCH /api/v2/drives/${driveId}/files/${read.fileId}`])
    expect(server.files[0].sentPayloads).toEqual(['envelope'])
    const [now] = await listContracts(server.client)
    expect(now).toEqual({ ...read, versionTag: server.files[0].versionTag, signed: [identity, sam], header: expect.anything() })
    expect(now.versionTag).not.toBe(read.versionTag)
    const reader = contractReader(server.client, now)
    expect(new TextDecoder().decode(await reader.envelope()), 'not the one the browser kept').toBe(envelopeAsJson(signed))
    const check = await checkContract(now, reader, async () => undefined)
    expect(check.files.map((file) => file.answer)).toEqual(['held', 'held'])
  })

  it('keeps the key of the file, with a new IV, and sends no key of it in the open', async () => {
    const { server, before } = await changed()

    const { keyHeader, sentInTheClear, openedWithTheSharedSecret } = server.files[0]
    const [then, now] = await Promise.all([before.keyHeader, keyHeader].map((one) => openClientLockedKeyHeader(one, { driveKey: server.driveKey })))
    expect(hex(now.aesKey)).toBe(hex(then.aesKey))
    expect(hex(now.iv)).not.toBe(hex(then.iv))
    for (const read of [sentInTheClear, openedWithTheSharedSecret]) expect(read).not.toContain(uint8ArrayToBase64(now.aesKey))
  })

  it('goes to the recipients, sealed again for each, with no notification, and lands in their copy', async () => {
    const { server, sams, signed, notSentTo } = await changed()

    expect(notSentTo).toEqual([])
    expect(server.files[0].transitOptions).toMatchObject({ recipients: [sam, merry], recipientKeyHeaders: expect.anything() })
    expect(server.files[0].transitOptions?.useAppNotification).toBeUndefined()
    const samsServer = await signedInBrowser(sam, sams)
    samsServer.receive(server.files[0])
    const [theirs] = await listContracts(samsServer.client)
    expect(theirs).toMatchObject({ from: identity, signed: [identity, sam] })
    expect(new TextDecoder().decode(await contractReader(samsServer.client, theirs).envelope())).toBe(envelopeAsJson(signed))
  })

  it('names those it is not sent to: who has no key now is asked for all the same, so that the identity notes it', async () => {
    const { server, notSentTo } = await changed({ sendTo: ({ [sam]: sams }) => ({ [sam]: sams }) })

    expect(notSentTo).toEqual([merry])
    expect(server.files[0].transitOptions?.recipients).toEqual([sam, merry])
  })

  it('is refused when the contract is another version by now, and leaves that one as it is', async () => {
    const { server, read, signed, keys } = await changed()
    const now = server.files[0].versionTag

    const refused = await changeContract(server.client, read, { envelope: signed }, { recipients: others, sendTo: keys }).catch((e) => e)

    expect(refused).toBeInstanceOf(ContractChanged)
    expect(failureInWords('Not signed', identity, refused)).toBe(
      'Not signed. The contract was changed in the meantime. Load this page again to see it as it is now.',
    )
    expect(server.files[0].versionTag).toBe(now)
  })

  it('works for a contract nobody else is on', async () => {
    const server = await signedInBrowser()
    const { signed } = await signedAndStored(server)
    const [read] = await listContracts(server.client)

    expect(await changeContract(server.client, read, { envelope: signed }, { recipients: [], sendTo: {} })).toEqual([])
    expect(server.files[0].transitOptions?.recipients).toEqual([])
  })

  it('may be of its content alone: no payload is sent, and the envelope and the files are read as before', async () => {
    const { server, signed, keys } = await changed()
    const [read] = await listContracts(server.client)
    const notification = 'frodo.dotyou.cloud still waits for your signature'

    await changeContract(server.client, read, { reminded: '2026-12-29T12:00:00Z' }, { recipients: [merry], sendTo: { [merry]: keys[merry] }, notification })

    expect(server.files[0].sentPayloads).toEqual([])
    expect(server.files[0].transitOptions).toMatchObject({
      recipients: [merry],
      useAppNotification: true,
      appNotificationOptions: { tagId: read.uniqueId, silent: false, unEncryptedMessage: notification },
    })
    const [now] = await listContracts(server.client)
    expect(now).toMatchObject({ reminded: '2026-12-29T12:00:00Z', signed: [identity, sam] })
    const reader = contractReader(server.client, now)
    expect(new TextDecoder().decode(await reader.envelope())).toBe(envelopeAsJson(signed))
    expect((await checkContract(now, reader, async () => undefined)).files.map((file) => file.answer)).toEqual(['held', 'held'])
  })
})

describe('an answer', () => {
  // Frodo's contract as it lands with Sam, and the key Sam needs to answer him
  async function asked() {
    const [frodos, sams] = [createExportedEccPair(), createExportedEccPair()]
    const frodo = await signedInBrowser(identity, frodos)
    await signedAndStored(frodo, theFiles(), { signers: [identity, sam] }, { [sam]: (await sams).publicKeyJwk })
    const server = await signedInBrowser(sam, sams)
    server.receive(frodo.files[0])
    const [theContract] = await listContracts(server.client)
    return { frodo, server, theContract, frodosKey: (await frodos).publicKeyJwk }
  }

  it('is a file without payloads, sent to the organizer alone, with a notification that says who answered and not what', async () => {
    const { server, theContract, frodosKey } = await asked()

    await storeAnswer(server.client, theContract, { answer: 'declined', note: 'Not this year.' }, frodosKey)

    const { transitOptions, appData, payloads, sentInTheClear, accessControlList } = server.files[1]
    expect(appData).toMatchObject({ fileType: 4102, groupId: theContract.uniqueId })
    expect(payloads.size).toBe(0)
    expect(accessControlList).toEqual({ requiredSecurityGroup: 'owner' })
    expect(transitOptions?.recipients).toEqual([identity])
    expect(transitOptions?.useAppNotification).toBe(true)
    expect(transitOptions?.appNotificationOptions).toMatchObject({
      tagId: theContract.uniqueId,
      silent: false,
      unEncryptedMessage: 'sam.dotyou.cloud answered your request for a signature',
    })
    for (const secret of ['declined', 'Not this year']) expect(sentInTheClear).not.toContain(secret)
  })

  it('is read by both: the signer, as their own, and the organizer, as from the signer; and is no contract', async () => {
    const { frodo, server, theContract, frodosKey } = await asked()
    await storeAnswer(server.client, theContract, { answer: 'declined', note: 'Not this year.' }, frodosKey)
    const says = { from: sam, contractId: theContract.uniqueId, answer: 'declined', note: 'Not this year.' }

    expect(await listAnswers(server.client)).toMatchObject([says])
    expect((await listContracts(server.client)).length).toBe(1)
    frodo.here()
    frodo.receive(server.files[1])
    expect(await listAnswers(frodo.client)).toMatchObject([says])
  })

  it('that the identity does not send is not kept either', async () => {
    const { server, theContract, frodosKey } = await asked()
    server.noLongerConnected.push(identity)

    const refused = await storeAnswer(server.client, theContract, { answer: 'declined' }, frodosKey).catch((e) => e)

    expect(refused).toBeInstanceOf(NotSent)
    expect(failureInWords('Not sent', sam, refused)).toBe('Not sent. sam.dotyou.cloud would not send it to frodo.dotyou.cloud.')
    expect(await listAnswers(server.client)).toEqual([])
  })

  it('is deleted for good, and nothing else is', async () => {
    const { server, theContract, frodosKey } = await asked()
    await storeAnswer(server.client, theContract, { answer: 'declined' }, frodosKey)
    const [answer] = await listAnswers(server.client)
    server.asked.length = 0

    await deleteAnswer(server.client, answer)

    expect(server.asked).toEqual([`POST /api/v2/drives/${driveId}/files/${answer.fileId}/hard-delete`])
    expect(server.files.map((file) => file.fileId)).toEqual([theContract.fileId])
    await expect(deleteAnswer(server.client, answer)).rejects.toThrow()
  })
})
