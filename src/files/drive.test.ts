import { createExportedEccPair } from '@homebase-id/js-lib/auth'
import { openClientLockedKeyHeader, uploadFile, type DotYouClient } from '@homebase-id/js-lib/core'
import { base64ToUint8Array, uint8ArrayToBase64 } from '@homebase-id/js-lib/helpers'
import { concatBytes } from '@noble/hashes/utils.js'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { checkContract } from '../check/checkContract'
import { openContract, withDocuments } from '../contracts/openContract'
import { mustGo, rejectContract } from '../contracts/rejectContract'
import { signAndSend, type NewContract } from '../contracts/signAndSend'
import { aContract, sendFrom, sign } from '../contracts/testSupport'
import { envelopeAsJson, readSignedEnvelope, signEnvelope } from '../envelope'
import { hex, signerWithANewKey } from '../envelope/testSupport'
import { answerUpload, isNotRead, signedBy } from './answerFile'
import { contractUpload, maxContentBytes, type Contract } from './contractFile'
import { documentsKept, documentsUpload } from './documentsFile'
import {
  changeContract,
  contractReader,
  deleteAnswer,
  drive,
  findDocuments,
  keep,
  maxEnvelopeBytes,
  readContract,
  readList,
  storeAnswer,
  storeContract,
  type ContractUpload,
  type SendTo,
} from './drive'
import { encryptPayload, pieceLength, type EncryptedPayload } from './encryptPayload'
import type { KeptUpload } from './fakeIdentity'
import { readPlainPieces } from './readPayload'
import { ContractChanged, failureInWords, NoDriveKey, NotDone, NothingGiven } from './refusal'
import {
  annex,
  answersIn,
  bytesOfLength,
  contract,
  contractsIn,
  documentsIn,
  envelopeOf,
  identity,
  listAnswers,
  listContracts,
  merry,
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
  const sent = await signAndSend(newContract({ signers: [identity], files, ...change }), identity, signer, async (upload) => {
    signed = await envelopeOf(upload)
    return storeContract(server.client, upload, sendTo)
  })
  return { signer, signed: signed!, ...sent }
}

// A contract of one small file, made by hand
const aSmallUpload = async (changed = (payload: EncryptedPayload) => payload): Promise<ContractUpload> => {
  const fileKey = new Uint8Array(16).fill(3)
  const payload = await encryptPayload(new Blob(['a']), fileKey, 'application/octet-stream')
  const envelope = await encryptPayload(new Blob(['{}']), fileKey, 'application/json')
  const about = { title: 'A', message: '', signers: [identity] }
  const uniqueId = crypto.randomUUID()
  return {
    documents: documentsUpload(fileKey, uniqueId, [changed(payload)]),
    contract: contractUpload(fileKey, uniqueId, about, [{ name: 'a.txt', size: 1, type: 'text/plain' }], { signed: [identity], payload: envelope }),
  }
}

// The newest contract in the drive, its documents, and what reads both
const readBack = async (client: DotYouClient) => {
  const [theContract] = await listContracts(client)
  const documents = (await findDocuments(client, theContract))!
  return { theContract, documents, reader: contractReader(client, theContract, documents) }
}
// As the page opens it
const openedBack = async (client: DotYouClient) => {
  const { theContract, documents, reader } = await readBack(client)
  return { reader, opened: withDocuments(await openContract(theContract, reader, client.getHostIdentity()), documents) }
}

// These requests are not answered, and everything else is
const failing = (server: Pick<Awaited<ReturnType<typeof signedInBrowser>>, 'fetch'>, isIt: (request: Request) => boolean) =>
  vi.stubGlobal('fetch', (...given: Parameters<typeof server.fetch>) => {
    const request = new Request(...given)
    return isIt(request) ? Promise.reject(new TypeError('fetch failed')) : server.fetch(request)
  })

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('storing a contract', () => {
  it("is two uploads to the app's drive, the documents first; the identity takes both: every payload's hash is that of the bytes sent", async () => {
    const server = await signedInBrowser()

    await signedAndStored(server)

    const upload = `POST /api/v2/drives/${driveId}/files`
    expect(server.asked).toEqual([upload, upload])
    expect(server.files.map((file) => [file.appData.fileType, [...file.payloads.keys()]])).toEqual([
      [4103, ['file0001', 'file0002']],
      [4101, ['envelope']],
    ])
    expect(server.files[0].appData.groupId).toBe(server.files[1].appData.uniqueId)
    expect(server.files[0].content, 'the documents file says nothing').toBeUndefined()
  })

  it('sends for every payload a descriptor with its key, type, IV and whole hash, as the identity reads them', async () => {
    const server = await signedInBrowser()

    await signedAndStored(server)

    const descriptors = server.files.flatMap((file) => file.descriptors)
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

  it('sends the bytes as they were encrypted here: the key of each file opens its payloads with their IV', async () => {
    const server = await signedInBrowser()

    const { signed } = await signedAndStored(server)

    const sent = async (key: string) => {
      const { descriptors, payloads, keyHeader } = server.files.find((file) => file.payloads.has(key))!
      const { aesKey } = await openClientLockedKeyHeader(keyHeader, { driveKey: server.driveKey })
      return opened({ payload: new Blob([payloads.get(key)!]), iv: base64ToUint8Array(descriptors.find((one) => one.payloadKey === key)!.iv) }, aesKey)
    }
    expect(print(await sent('file0001'))).toBe(print(contract))
    expect(print(await sent('file0002'))).toBe(print(annex))
    expect(new TextDecoder().decode(await sent('envelope'))).toBe(envelopeAsJson(signed))
  })

  it('locks the key of the file with the key of the drive: the identity is sent no key of the file that its shared secret opens', async () => {
    const server = await signedInBrowser()
    const upload = await aSmallUpload()

    await storeContract(server.client, upload, {})

    expect(server.files.length).toBe(2)
    for (const { keyHeader, sentInTheClear, openedWithTheSharedSecret } of server.files) {
      expect(keyHeader.type, 'the type of a key header locked with the key of a zero-knowledge drive').toBe(13)
      const withTheDriveKey = await openClientLockedKeyHeader(keyHeader, { driveKey: server.driveKey })
      expect(hex(withTheDriveKey.aesKey)).toBe(hex(upload.contract.fileKey))

      for (const read of [sentInTheClear, openedWithTheSharedSecret]) expect(read).not.toContain(uint8ArrayToBase64(upload.contract.fileKey))
    }
  })

  it('is refused by the identity when the key of the file comes locked with the shared secret, as for a drive it can open', async () => {
    const server = await signedInBrowser()
    // What js-lib does for a drive it does not know as zero knowledge
    server.kept.delete('zk-drives')
    const { fileKey, metadata, payloads } = (await aSmallUpload()).contract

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

    for (const { sentInTheClear, openedWithTheSharedSecret, accessControlList } of server.files) {
      for (const read of [sentInTheClear, openedWithTheSharedSecret])
        for (const secret of ['with Sam', 'Friday', 'annex', 'pdf', 'text/plain', String(contract.length)]) expect(read).not.toContain(secret)
      expect(accessControlList).toEqual({ requiredSecurityGroup: 'owner' })
    }
    expect(contractsIn(server)[0].content, 'the content is not sent as JSON').not.toContain('files')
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
    expect(server.files).toEqual([])
  })
})

describe('storing a contract, when one of the two uploads fails', () => {
  // What comes of the first or the second upload instead; the other goes as always
  const instead = (server: Awaited<ReturnType<typeof signedInBrowser>>, which: 1 | 2, answer: (go: () => Promise<Response>) => Promise<Response>) => {
    let uploads = 0
    vi.stubGlobal('fetch', (input: Request | string | URL, init?: RequestInit) => {
      const request = new Request(input, init)
      const isUpload = request.method === 'POST' && request.url.endsWith('/files')
      return isUpload && ++uploads === which ? answer(() => server.fetch(request)) : server.fetch(request)
    })
  }
  const refused = async () => Response.json({ title: 'No room', status: 507 }, { status: 507 })
  const toSam = async () => ({ [sam]: (await createExportedEccPair()).publicKeyJwk })

  it('stores and sends no contract when the documents are not stored', async () => {
    const server = await signedInBrowser()
    instead(server, 1, refused)

    const failed = await signedAndStored(server, theFiles(), { signers: [identity, sam] }, await toSam()).catch((e) => e)

    expect(failureInWords('Not sent', identity, failed)).toBe('Not sent. frodo.dotyou.cloud refused: No room (507)')
    expect(server.files).toEqual([])
    expect(server.asked, 'the contract is not tried').toEqual([])
  })

  it('deletes the documents again, for good, when the contract is not stored', async () => {
    const server = await signedInBrowser()
    const before = await signedAndStored(server)
    const kept = server.files.map((file) => file.fileId)
    instead(server, 2, refused)

    const failed = await signedAndStored(server, theFiles(), { signers: [identity, sam] }, await toSam()).catch((e) => e)

    expect(before.notSentTo).toEqual([])
    expect(failureInWords('Not sent', identity, failed)).toBe('Not sent. frodo.dotyou.cloud refused: No room (507)')
    expect(server.asked.at(-1)).toMatch(/\/hard-delete$/)
    expect(server.files.map((file) => file.fileId), 'those of the contract before stay').toEqual(kept)
  })

  it('is sent, and keeps its documents, when it was stored after all and only the answer was lost: for whom it was queued is not known', async () => {
    const server = await signedInBrowser()
    instead(server, 2, async (go) => {
      await go()
      throw new TypeError('fetch failed')
    })

    expect(await signedAndStored(server, theFiles(), { signers: [identity, sam] }, await toSam())).toMatchObject({ to: [sam], notSentTo: [], notKnown: true })

    const { theContract, documents } = await readBack(server.client)
    expect(documents.stored.map((file) => file.key)).toEqual(theContract.files.map((file) => file.key))
  })

  it('fails with why the contract was not stored, also when the documents cannot be deleted either', async () => {
    const server = await signedInBrowser()
    instead(server, 2, async () => {
      failing(server, ({ url }) => url.endsWith('/hard-delete'))
      return refused()
    })

    const failed = await signedAndStored(server).catch((e) => e)

    expect(failureInWords('Not stored', identity, failed)).toBe('Not stored. frodo.dotyou.cloud refused: No room (507)')
    expect(contractsIn(server), 'what stays is shown nowhere').toEqual([])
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
        fileId: contractsIn(server)[1].fileId,
        uniqueId: contractsIn(server)[1].appData.uniqueId,
        versionTag: contractsIn(server)[1].versionTag,
        created: 1_800_000_000_003,
        ...about,
        files: [{ key: 'file0001', name: 'empty.bin', size: 0, type: '' }],
        header: expect.objectContaining({ fileId: contractsIn(server)[1].fileId }),
      },
      {
        fileId: contractsIn(server)[0].fileId,
        uniqueId: contractsIn(server)[0].appData.uniqueId,
        versionTag: contractsIn(server)[0].versionTag,
        created: 1_800_000_000_001,
        ...about,
        files: [
          { key: 'file0001', name: 'Contract with Sam.pdf', size: contract.length, type: 'application/pdf' },
          { key: 'file0002', name: 'annex.txt', size: annex.length, type: 'text/plain' },
        ],
        header: expect.objectContaining({ fileId: contractsIn(server)[0].fileId }),
      },
    ])
  })

  it('come each with the header of the file: its key as it is stored, and the IV of its envelope', async () => {
    const server = await signedInBrowser()
    await signedAndStored(server)

    const [{ header }] = await listContracts(server.client)

    const { keyHeader, descriptors } = contractsIn(server)[0]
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

    expect(contracts.map((one) => one.fileId)).toEqual(contractsIn(server).map((file) => file.fileId).reverse())
    expect(server.asked.length, 'two answers of 100 at most').toBe(2)
  })

  it('are listed without a file in the drive that is no contract, and with one that is and cannot be read', async () => {
    const server = await signedInBrowser()
    const warned = vi.spyOn(console, 'warn').mockImplementation(() => {})
    await signedAndStored(server)
    const { fileKey, metadata, payloads } = (await aSmallUpload()).contract
    for (const uniqueId of [metadata.appData.uniqueId, undefined]) {
      const another = { ...metadata, appData: { ...metadata.appData, uniqueId, content: '{"note":"not of this app"}' } }
      await uploadFile(server.client, { storageOptions: { drive } }, another, payloads, undefined, true, undefined, { aesKey: fileKey })
    }

    const contracts = await listContracts(server.client)

    expect(contractsIn(server)).toHaveLength(3)
    expect(contracts.map((one) => one.unreadable?.why)).toEqual(['What came cannot be read as a contract: its content has no title or no message.', undefined])
    expect(warned).toHaveBeenCalledTimes(1)
    expect(String(warned.mock.calls[0][0])).toContain('is no contract: it has no unique id')
  })

  it('are listed with the answers in one reading, whatever else is in the drive', async () => {
    const { frodo, sams } = await aContract()
    sams.here()
    const [theContract] = await listContracts(sams.client)
    await storeAnswer(sams.client, theContract, { answer: 'declined' }, frodo.drive.publicKeyJwk)
    sams.asked.length = 0

    const { contracts, answers } = await readList(sams.client)

    expect([contracts.length, answers.length]).toEqual([1, 1])
    expect(sams.asked).toEqual([`POST /api/v2/drives/${driveId}/files/query-batch`])
  })

  it('are read one by one too, as each is now; one that is gone is none', async () => {
    const server = await signedInBrowser()
    await signedAndStored(server)
    await signedAndStored(server, [new File([], 'empty.bin')])
    const [, first] = await listContracts(server.client)

    expect(await readContract(server.client, first)).toEqual(first)
    expect(await readContract(server.client, { ...first, fileId: crypto.randomUUID() })).toBeUndefined()
    expect(await readContract(server.client, { ...first, uniqueId: crypto.randomUUID() })).toBeUndefined()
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
      const { documents, reader } = await readBack(server.client)
      server.asked.length = 0

      const pieces: Uint8Array[] = []
      await readPlainPieces(documents.stored[0].storedLength, reader.rangeOf('file0001'), (piece) => pieces.push(piece))

      expect(print(concatBytes(...pieces))).toBe(print(plain))
      expect(server.asked.length, 'one request for each piece of the stored bytes').toBe(Math.ceil((length + 1) / pieceLength))
      for (const asked of server.asked) expect(asked).toMatch(/\/payload\/file0001\/\d+\/\d+$/)
    },
  )

  it('asks the identity for a piece and a block on either side of it at a time, and never for the header of the file', async () => {
    const server = await signedInBrowser()
    await signedAndStored(server)
    const { documents, reader } = await readBack(server.client)
    server.asked.length = 0

    await readPlainPieces(documents.stored[0].storedLength, reader.rangeOf('file0001'), () => {})

    const route = `GET /api/v2/drives/${driveId}/files/${documents.fileId}/payload/file0001`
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
    const { documents, reader } = await readBack(server.client)

    expect(documents.stored.map((file) => file.storedLength)).toEqual([1040, 32])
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
    const { theContract, documents, reader } = await readBack(server.client)

    await expect(reader.rangeOf('file0009')(0, 16)).rejects.toThrow(`Nothing for the payload file0009 of the file ${documents.fileId}`)
    await expect(contractReader(server.client, { ...theContract, fileId: crypto.randomUUID() }).envelope()).rejects.toThrow('Nothing for the payload envelope')
  })
})

describe('signed and stored, then listed and checked', () => {
  it('says of each file that it is what the envelope holds, and that the envelope is intact, signed with the published key', async () => {
    const server = await signedInBrowser()
    const { signer } = await signedAndStored(server)
    const { opened, reader } = await openedBack(server.client)

    const check = await checkContract(opened, reader, async () => signer.publicKeyJwk)

    expect(check.files).toEqual([
      { name: 'Contract with Sam.pdf', answer: 'held' },
      { name: 'annex.txt', answer: 'held' },
    ])
    expect(check.envelope).toMatchObject({ read: true, intact: true, signatures: [{ identity, key: { is: 'published' } }] })
  })

  it('says a file is not what the envelope holds when the identity gives other bytes for it', async () => {
    const server = await signedInBrowser()
    const { signer } = await signedAndStored(server)
    const { opened, reader } = await openedBack(server.client)
    const stored = documentsIn(server)[0].payloads.get('file0002')!
    stored[3] ^= 1

    const check = await checkContract(opened, reader, async () => signer.publicKeyJwk)

    expect(check.files.map((file) => file.answer)).toEqual(['held', 'not held'])
  })
})

describe('an envelope that is larger than any this app makes', () => {
  it('is not read: the contract is not to be trusted', async () => {
    const server = await signedInBrowser()
    await signedAndStored(server)
    // The identity says how much is stored, and what it is comes from whoever sent it
    contractsIn(server)[0].payloads.set('envelope', new Uint8Array(100_016))
    const { theContract, reader } = await readBack(server.client)
    server.asked.length = 0

    const opened = await openContract(theContract, reader, identity)

    expect(opened.notTrusted).toBe('What came with it cannot be read as a signed envelope: It is larger than any this app makes: 97.6 kB')
    expect(opened.known.signers).toEqual([])
    expect(server.asked).toEqual([])
  })

  it('is never one of this app, with everything at its limit', async () => {
    const who = Array.from({ length: 20 }, (_, i) => `${'somebody'.repeat(7)}${i}.${'example'.repeat(7)}.com`)
    const files = Array.from({ length: 5 }, (_, i) => new File(['a'], `${i}${'n'.repeat(200)}`))
    let signed: Awaited<ReturnType<typeof envelopeOf>> | undefined
    const draft = newContract({ title: 't'.repeat(100), signers: who, files })
    await signAndSend(draft, identity, undefined, async (upload) => void (signed = await envelopeOf(upload)))
    for (const name of who) signed = await signEnvelope(signed!, await signerWithANewKey(name))

    expect(envelopeAsJson(signed!).length).toBeLessThan(maxEnvelopeBytes / 2)
    const { metadata, payloads } = await answerUpload(crypto.randomUUID(), { answer: 'signed', envelope: signed!, signature: signed!.Signatures[19], message: '\uffff'.repeat(1000) })
    expect(new TextEncoder().encode(metadata.appData.content!).length, 'what an answer says fits').toBeLessThanOrEqual(maxContentBytes)
    expect(payloads[0].payload.size, 'and it holds all twenty').toBeLessThan(maxEnvelopeBytes / 2)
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
    const { theContract, reader } = await readBack(server.client)
    change(server.kept)
    server.asked.length = 0

    const stored = await storeContract(server.client, await aSmallUpload(), {}).catch((e) => e)
    const listed = await listContracts(server.client).catch((e) => e)
    const envelope = await reader.envelope().catch((e) => e)
    const range = await reader.rangeOf('file0001')(0, 16).catch((e) => e)
    const documents = await findDocuments(server.client, theContract).catch((e) => e)

    for (const failed of [stored, listed, documents, envelope, range]) expect(failed).toBeInstanceOf(NoDriveKey)
    expect(server.asked).toEqual([])
    expect(server.files.length).toBe(2)
  })
})

describe('sending a contract', () => {
  it('seals the key of each of the two files for each of the other signers, for their own drive, and queues both for them', async () => {
    const [sams, merrys] = [await createExportedEccPair(), await createExportedEccPair()]
    const server = await signedInBrowser()

    const sendTo = { [sam]: sams.publicKeyJwk, [merry]: merrys.publicKeyJwk }
    const { notSentTo } = await signedAndStored(server, theFiles(), { signers: [identity, sam, merry] }, sendTo)

    expect(notSentTo).toEqual([])
    expect(server.files.length).toBe(2)
    for (const { transitOptions, keyHeader, allowDistribution } of server.files) {
      expect(allowDistribution).toBe(true)
      expect(transitOptions?.recipients).toEqual([sam, merry])
      const { aesKey } = await openClientLockedKeyHeader(keyHeader, { driveKey: server.driveKey })
      const sealedFor = transitOptions!.recipientKeyHeaders
      expect(hex((await openClientLockedKeyHeader(sealedFor[sam], { writeOnlyPrivateKey: sams.privateKeyPkcs8 })).aesKey)).toBe(hex(aesKey))
      expect(hex((await openClientLockedKeyHeader(sealedFor[merry], { writeOnlyPrivateKey: merrys.privateKeyPkcs8 })).aesKey)).toBe(hex(aesKey))
    }
  })

  it('notifies them once, with the contract, and says only who asks for a signature', async () => {
    const server = await signedInBrowser()

    await signedAndStored(server, theFiles(), { signers: [identity, sam] }, { [sam]: (await createExportedEccPair()).publicKeyJwk })

    expect(documentsIn(server)[0].transitOptions?.useAppNotification).toBeUndefined()
    const { transitOptions, appData } = contractsIn(server)[0]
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
    expect(contractsIn(server).length, 'it is stored all the same').toBe(1)
  })

  it('names somebody for whom only the contract is not queued', async () => {
    const server = await signedInBrowser()
    const { publicKeyJwk } = await createExportedEccPair()
    const upload = await aSmallUpload()
    const fetch = server.fetch
    vi.stubGlobal('fetch', async (...asked: Parameters<typeof fetch>) => {
      const answer = await fetch(...asked)
      server.noLongerConnected.push(merry) // from after the first upload
      return answer
    })

    expect(await storeContract(server.client, upload, { [sam]: publicKeyJwk, [merry]: publicKeyJwk })).toEqual({ to: [sam, merry], notSentTo: [merry] })
  })

  it('asks nobody for a signature who is not sent the documents', async () => {
    const server = await signedInBrowser()
    const { publicKeyJwk } = await createExportedEccPair()
    server.noLongerConnected.push(merry)

    await storeContract(server.client, await aSmallUpload(), { [sam]: publicKeyJwk, [merry]: publicKeyJwk })

    expect(documentsIn(server)[0].transitOptions?.recipients).toEqual([sam, merry])
    expect(contractsIn(server)[0].transitOptions?.recipients).toEqual([sam])
  })

  it('sends nothing, and notifies nobody, when there are no others', async () => {
    const server = await signedInBrowser()

    const { notSentTo } = await signedAndStored(server)

    expect(notSentTo).toEqual([])
    expect(server.files.map((file) => file.transitOptions)).toEqual([undefined, undefined])
  })
})

describe('a contract that came from another identity', () => {
  // Frodo signs and sends it, and it lands in the drive of Sam, whose browser this then is
  async function received(which = (frodos: { files: KeptUpload[] }) => frodos.files) {
    const sams = createExportedEccPair()
    const frodos = await signedInBrowser()
    const sentTo = { [sam]: (await sams).publicKeyJwk }
    const { signer, signed } = await signedAndStored(frodos, theFiles(), { signers: [identity, sam] }, sentTo)
    const server = await signedInBrowser(sam, sams)
    for (const file of which(frodos)) server.receive(file)
    return { frodos, server, signer, signed }
  }

  it('is listed, from the identity that sent it, and its files and envelope are read as those of one of their own', async () => {
    const { server, signed } = await received()

    const { theContract, documents, reader } = await readBack(server.client)

    expect(theContract).toMatchObject({ from: identity, title: 'A contract with Sam', signers: [identity, sam], signed: [identity] })
    expect(new TextDecoder().decode(await reader.envelope())).toBe(envelopeAsJson(signed))
    const pieces: Uint8Array[] = []
    await readPlainPieces(documents.stored[0].storedLength, reader.rangeOf('file0001'), (piece) => pieces.push(piece))
    expect(print(concatBytes(...pieces))).toBe(print(contract))
  })

  it('opens as a contract to trust, which waits for the reader, and checks out but for that', async () => {
    const { server, signer } = await received()
    const { opened, reader } = await openedBack(server.client)

    const check = await checkContract(opened, reader, async () => signer.publicKeyJwk)

    expect(opened.notTrusted).toBeUndefined()
    expect(opened.signers.filter((one) => !one.signedAt).map((one) => one.identity)).toEqual([sam])
    expect(check.files.map((file) => file.answer)).toEqual(['held', 'held'])
    expect(check.envelope).toMatchObject({ intact: true, complete: false, signatures: [{ identity, key: { is: 'published' } }] })
  })

  it('is listed and opened when its documents have not come, and finds them once they have', async () => {
    const { frodos, server } = await received(contractsIn)
    const [theContract] = await listContracts(server.client)

    expect(await findDocuments(server.client, theContract)).toBeUndefined()
    const reader = contractReader(server.client, theContract)
    expect(await openContract(theContract, reader, sam)).toMatchObject({ known: { documentsMissing: true }, notTrusted: undefined, title: 'A contract with Sam' })
    await expect(reader.rangeOf('file0001')(0, 16)).rejects.toBeInstanceOf(NothingGiven)

    server.receive(documentsIn(frodos)[0])
    expect((await findDocuments(server.client, theContract))?.stored.map((file) => file.key)).toEqual(['file0001', 'file0002'])
  })

  it('is not shown the documents that anybody else left for it, however many, and before or after those of its sender', async () => {
    const { frodos, server } = await received(contractsIn)
    const [theContract] = await listContracts(server.client)
    const [theirs] = documentsIn(frodos)
    const forge = () => server.receive({ ...theirs, from: merry, appData: { ...theirs.appData, uniqueId: crypto.randomUUID() } })

    for (let i = 0; i < 101; i++) forge()
    expect(await findDocuments(server.client, theContract)).toBeUndefined()

    server.receive(theirs)
    for (let i = 0; i < 101; i++) forge()
    const documents = await findDocuments(server.client, theContract)
    expect(documents?.fileId).toBe(server.files.find((file) => file.from === identity && file.appData.fileType === 4103)!.fileId)
  })

  it('never has the documents of another contract', async () => {
    const { server } = await received()
    const [theContract] = await listContracts(server.client)

    expect(await findDocuments(server.client, { ...theContract, uniqueId: crypto.randomUUID() })).toBeUndefined()
  })

  it('that has documents alone, without the contract, is shown nowhere', async () => {
    const { server } = await received(documentsIn)

    expect(await listContracts(server.client)).toEqual([])
    expect(await listAnswers(server.client)).toEqual([])
  })

  it('is in the list as one that cannot be read when its content does not open', async () => {
    const { server } = await received()
    const [good] = contractsIn(server)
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

    // Whose fault it is that a key does not open can't be told: that one is not unreadable
    expect(contracts.map((one) => [one.unreadable?.fails, one.isLocked, one.title])).toEqual([
      [undefined, true, "A contract from frodo.dotyou.cloud that this browser can't open"],
      ['broken', undefined, 'A contract that cannot be shown'],
      [undefined, undefined, 'A contract with Sam'],
    ])
    expect(await readContract(server.client, contracts[1])).toEqual(contracts[1])
    const refused = await readContract(server.client, contracts[0]).catch((e) => e)
    expect(failureInWords('Not signed', sam, refused)).toBe("Not signed. This browser can't open it. Sign out and in again.")
  })
})

describe('changing a contract', () => {
  // Frodo's contract with Sam and Merry, which Sam then signs
  const others = [sam, merry]
  // Small ones: that a large document is read back in pieces is said above
  const smallFiles = () => [new File([bytesOfLength(1025)], 'Contract with Sam.pdf'), new File([annex], 'annex.txt')]
  async function changed(change: { sendTo?: (keys: SendTo) => SendTo } = {}) {
    const [sams, merrys] = [createExportedEccPair(), createExportedEccPair()]
    const server = await signedInBrowser()
    const keys = { [sam]: (await sams).publicKeyJwk, [merry]: (await merrys).publicKeyJwk }
    await signedAndStored(server, smallFiles(), { signers: [identity, sam, merry] }, keys)
    const before = structuredClone({ ...contractsIn(server)[0], payloads: undefined })
    const documentsBefore = structuredClone(documentsIn(server)[0])
    const [read] = await listContracts(server.client)
    const envelope = await readSignedEnvelope(await contractReader(server.client, read).envelope())
    const signed = await signEnvelope(envelope, await signerWithANewKey(sam))
    server.asked.length = 0
    const { notSentTo } = await changeContract(server.client, read, { envelope: signed }, { recipients: others, sendTo: (change.sendTo ?? ((same) => same))(keys) })
    return { server, sams, keys, before, documentsBefore, read, signed, notSentTo }
  }

  it('sends the envelope alone, in one request, and leaves the documents as they are: they are read as before', async () => {
    const { server, read, signed, documentsBefore } = await changed()

    expect(server.asked).toEqual([`PATCH /api/v2/drives/${driveId}/files/${read.fileId}`])
    expect(contractsIn(server)[0].sentPayloads).toEqual(['envelope'])
    expect(documentsIn(server)).toEqual([documentsBefore])
    const { theContract: now, reader } = await readBack(server.client)
    expect(now).toEqual({ ...read, versionTag: contractsIn(server)[0].versionTag, signed: [identity, sam], header: expect.anything() })
    expect(now.versionTag).not.toBe(read.versionTag)
    expect(new TextDecoder().decode(await reader.envelope()), 'not the one the browser kept').toBe(envelopeAsJson(signed))
    const check = await checkContract((await openedBack(server.client)).opened, reader, async () => undefined)
    expect(check.files.map((file) => file.answer)).toEqual(['held', 'held'])
  })

  it('keeps the key of the file, with a new IV, and sends no key of it in the open', async () => {
    const { server, before } = await changed()

    const { keyHeader, sentInTheClear, openedWithTheSharedSecret } = contractsIn(server)[0]
    const [then, now] = await Promise.all([before.keyHeader, keyHeader].map((one) => openClientLockedKeyHeader(one, { driveKey: server.driveKey })))
    expect(hex(now.aesKey)).toBe(hex(then.aesKey))
    expect(hex(now.iv)).not.toBe(hex(then.iv))
    for (const read of [sentInTheClear, openedWithTheSharedSecret]) expect(read).not.toContain(uint8ArrayToBase64(now.aesKey))
  })

  it('goes to the recipients, sealed again for each, with no notification, and lands in their copy', async () => {
    const { server, sams, signed, notSentTo } = await changed()

    expect(notSentTo).toEqual([])
    expect(contractsIn(server)[0].transitOptions).toMatchObject({ recipients: [sam, merry], recipientKeyHeaders: expect.anything() })
    expect(contractsIn(server)[0].transitOptions?.useAppNotification).toBeUndefined()
    const samsServer = await signedInBrowser(sam, sams)
    samsServer.receive(contractsIn(server)[0])
    const [theirs] = await listContracts(samsServer.client)
    expect(theirs).toMatchObject({ from: identity, signed: [identity, sam] })
    expect(new TextDecoder().decode(await contractReader(samsServer.client, theirs).envelope())).toBe(envelopeAsJson(signed))
  })

  it('names those it is not sent to: who has no key now is asked for all the same, so that the identity notes it', async () => {
    const { server, notSentTo } = await changed({ sendTo: ({ [sam]: sams }) => ({ [sam]: sams }) })

    expect(notSentTo).toEqual([merry])
    expect(contractsIn(server)[0].transitOptions?.recipients).toEqual([sam, merry])
  })

  it('is refused when the contract is another version by now, and leaves that one as it is', async () => {
    const { server, read, signed, keys } = await changed()
    const now = contractsIn(server)[0].versionTag

    const refused = await changeContract(server.client, read, { envelope: signed }, { recipients: others, sendTo: keys }).catch((e) => e)

    expect(refused).toBeInstanceOf(ContractChanged)
    expect(failureInWords('Not signed', identity, refused)).toBe(
      'Not signed. The contract was changed in the meantime.',
    )
    expect(contractsIn(server)[0].versionTag).toBe(now)
  })

  // What becomes of the change; everything else goes as always
  const onChange = (server: Awaited<ReturnType<typeof signedInBrowser>>, answer: (go: () => Promise<Response>) => Promise<Response>) =>
    vi.stubGlobal('fetch', (input: Request | string | URL, init?: RequestInit) => {
      const request = new Request(input, init)
      return request.method === 'PATCH' ? answer(() => server.fetch(request)) : server.fetch(request)
    })
  const cancelled = { time: '2026-12-29T12:00:00Z', message: 'We moved.' }

  it('is done when it is there and only the answer was lost: for whom it was queued is not known, but for who has no key', async () => {
    const { server, keys } = await changed()
    const [read] = await listContracts(server.client)
    onChange(server, async (go) => {
      await go()
      throw new TypeError('fetch failed')
    })

    const sent = await changeContract(server.client, read, { cancelled }, { recipients: others, sendTo: { [sam]: keys[sam] } })

    expect(sent).toEqual({ to: others, notSentTo: [merry], notKnown: true })
    expect((await listContracts(server.client))[0].cancelled).toEqual(cancelled)
  })

  it.each<[string, (server: Awaited<ReturnType<typeof signedInBrowser>>, read: Contract, keys: SendTo) => Promise<unknown>]>([
    ['nothing came of it', async () => {}],
    // The same contract in another version, and not with this change
    [
      'another change was made in the meantime',
      async (server, read, keys) => {
        vi.stubGlobal('fetch', server.fetch)
        await changeContract(server.client, read, { reminded: '2026-12-28T08:00:00Z' }, { recipients: others, sendTo: keys })
      },
    ],
  ])('is not done when the identity was not reached and %s', async (_, meanwhile) => {
    const { server, keys } = await changed()
    const [read] = await listContracts(server.client)
    onChange(server, async () => {
      await meanwhile(server, read, keys)
      throw new TypeError('fetch failed')
    })

    await expect(changeContract(server.client, read, { cancelled }, { recipients: others, sendTo: keys })).rejects.toThrow('Network Error')
    const now = (await listContracts(server.client))[0]
    onChange(server, async () => Promise.reject(new TypeError('fetch failed')))
    await expect(changeContract(server.client, now, {}, { recipients: others, sendTo: keys }), 'the same once more').rejects.toThrow('Network Error')
  })

  it('works for a contract nobody else is on', async () => {
    const server = await signedInBrowser()
    const { signed } = await signedAndStored(server, smallFiles())
    const [read] = await listContracts(server.client)

    expect(await changeContract(server.client, read, { envelope: signed }, { recipients: [], sendTo: {} })).toEqual({ to: [], notSentTo: [] })
    expect(contractsIn(server)[0].transitOptions?.recipients).toEqual([])
  })

  it('may be of its content alone: no payload is sent, and the envelope and the documents are read as before', async () => {
    const { server, signed, keys, documentsBefore } = await changed()
    const [read] = await listContracts(server.client)
    const notification = 'frodo.dotyou.cloud still waits for your signature'

    await changeContract(server.client, read, { reminded: '2026-12-29T12:00:00Z' }, { recipients: [merry], sendTo: { [merry]: keys[merry] }, notification })

    expect(contractsIn(server)[0].sentPayloads).toEqual([])
    expect(contractsIn(server)[0].transitOptions).toMatchObject({
      recipients: [merry],
      useAppNotification: true,
      appNotificationOptions: { tagId: read.uniqueId, silent: false, unEncryptedMessage: notification },
    })
    expect(documentsIn(server)).toEqual([documentsBefore])
    const { theContract: now, reader } = await readBack(server.client)
    expect(now).toMatchObject({ reminded: '2026-12-29T12:00:00Z', signed: [identity, sam] })
    expect(new TextDecoder().decode(await reader.envelope())).toBe(envelopeAsJson(signed))
    expect((await checkContract((await openedBack(server.client)).opened, reader, async () => undefined)).files.map((file) => file.answer)).toEqual(['held', 'held'])
  })
})

describe('the documents of a contract that the reader is about to sign', () => {
  const landed = async () => {
    const made = await aContract()
    made.sams.here()
    return { ...made, ...(await readBack(made.sams.client)) }
  }

  it('are theirs once they wrote them, with nothing changed and nothing sent: until then who sent them can take them away', async () => {
    const { frodo, sams, theContract, documents } = await landed()
    const before = structuredClone(documentsIn(sams)[0])
    sams.asked.length = 0

    await keep(sams.client, documents, documentsKept(theContract.uniqueId, documents))

    expect(sams.asked).toEqual([`PATCH /api/v2/drives/${driveId}/files/${documents.fileId}`])
    const [now] = documentsIn(sams)
    expect(now).toMatchObject({ appData: before.appData, from: identity, sentPayloads: [], payloads: before.payloads, transitOptions: { recipients: [] } })
    expect(now.versionTag).not.toBe(before.versionTag)
    const { reader } = await readBack(sams.client)
    expect(await reader.rangeOf('file0001')(0, documents.stored[0].storedLength), 'they are read as before').toEqual(annex)
    sams.takenBack(documentsIn(frodo)[0])
    sams.receive({ ...documentsIn(frodo)[0], payloads: new Map() })
    expect(documentsIn(sams)).toEqual([now])
  })

  it('are not when they are another version than was read by then', async () => {
    const { frodo, sams, theContract, documents } = await landed()
    sams.receive({ ...documentsIn(frodo)[0], versionTag: 'another' })

    await expect(keep(sams.client, documents, documentsKept(theContract.uniqueId, documents))).rejects.toBeInstanceOf(ContractChanged)
  })
})

describe('an answer', () => {
  // Frodo's contract as it lands with Sam, and the key Sam needs to answer him
  async function asked() {
    const { frodo, sams: server } = await aContract()
    server.here()
    const [theContract] = await listContracts(server.client)
    return { frodo, server, theContract, frodosKey: frodo.drive.publicKeyJwk }
  }

  it('is a file without payloads, sent to the organizer alone, with a notification that says who answered and not what', async () => {
    const { server, theContract, frodosKey } = await asked()

    await storeAnswer(server.client, theContract, { answer: 'declined', note: 'Not this year.' }, frodosKey)

    const { transitOptions, appData, payloads, sentInTheClear, accessControlList } = answersIn(server)[0]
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
    frodo.receive(answersIn(server)[0])
    expect(await listAnswers(frodo.client)).toMatchObject([says])
  })

  // Else what the reader signed would pass for a contract they did not sign
  it('that says signed holds what the reader signed, which is read of nobody else’s; one that cannot be read now says that they signed all the same', async () => {
    const { frodo, sams } = await aContract()
    await sign(sams)
    frodo.receive(answersIn(sams)[0])

    sams.here()
    const [{ signed }] = await listAnswers(sams.client)
    expect(signed?.Signatures.map((one) => one.Identity)).toEqual([identity, sam])
    frodo.here()
    frodo.asked.length = 0
    expect((await listAnswers(frodo.client))[0]).toMatchObject({ answer: 'signed', signature: signed!.Signatures[1] })
    expect(frodo.asked.filter((asked) => asked.includes('/payload/'))).toEqual([])
    const { client } = sams
    sams.here()
    failing(sams, ({ url }) => url.includes('/payload/'))
    const { contracts, answers } = await readList(client)
    expect([contracts, answers].map((all) => all.length)).toEqual([1, 1])
    expect(answers[0]).toEqual({ fileId: expect.any(String), created: expect.any(Number), from: sam, contractId: contracts[0].uniqueId, answer: 'signed' })
    expect(isNotRead(signedBy(sam, contracts[0], answers))).toBe(true)
  })

  it.each<[string, (file: KeptUpload) => void]>([
    ['its envelope is damaged', (file) => void file.payloads.set('envelope', new Uint8Array(32))],
    ['its content is', (file) => void (file.content = btoa('damaged'))],
    ['its key does not open', (file) => void (file.keyHeader = { ...file.keyHeader, encryptedAesKey: btoa('no key') })],
  ])('that says signed is still one when %s: the rest is listed, and the one contract is never rejected', async (_, damage) => {
    const { frodo, asked: others, sams } = await aContract()
    await sign(sams)
    await sendFrom(frodo, others, { title: 'Another one' })
    damage(answersIn(sams)[0])
    sams.here()

    const { contracts, answers } = await readList(sams.client)

    expect(contracts.map((one) => [one.title, isNotRead(signedBy(sam, one, answers))])).toEqual([['Another one', false], ['A contract with Sam', true]])
    const [, signed] = contracts
    const opened = await openContract(signed, contractReader(sams.client, signed), sam, signedBy(sam, signed, answers))
    expect(isNotRead(opened.answer)).toBe(true)
    expect(mustGo(signed, { ...opened, fails: 'broken' }, sam, answers)).toBeUndefined()
    await expect(rejectContract(sam, signed, 'broken')).resolves.toBeUndefined()
    expect(contractsIn(sams)).toHaveLength(2)
    // Its organizer takes it away: what is left is that Sam signed
    sams.takenBack(contractsIn(frodo)[0])
    expect((await readList(sams.client)).contracts.map((one) => one.title)).toEqual(['Another one'])
  })

  it('leaves a contract that is there and does not open what it is: its organizer did not remove it', async () => {
    const { sams } = await aContract()
    await sign(sams)
    contractsIn(sams)[0].keyHeader = { ...contractsIn(sams)[0].keyHeader, encryptedAesKey: btoa('no key') }
    sams.here()

    expect((await listContracts(sams.client)).map(({ from, isLocked, organizerDid }) => [from, isLocked, organizerDid])).toEqual([[identity, true, undefined]])
  })

  // What comes of the upload instead
  const instead = (server: Awaited<ReturnType<typeof asked>>['server'], answer: (go: () => Promise<Response>) => Promise<Response>) =>
    vi.stubGlobal('fetch', (input: Request | string | URL, init?: RequestInit) => {
      const request = new Request(input, init)
      return request.method === 'POST' && request.url.endsWith('/files') ? answer(() => server.fetch(request)) : server.fetch(request)
    })

  it('is sent when it is there and only what the identity said to it was lost: it is not given a second time', async () => {
    const { server, theContract, frodosKey } = await asked()
    instead(server, async (go) => {
      await go()
      throw new TypeError('fetch failed')
    })

    await storeAnswer(server.client, theContract, { answer: 'declined' }, frodosKey)

    expect(await listAnswers(server.client)).toMatchObject([{ from: sam, answer: 'declined' }])
  })

  it('is not sent when it is not there, however many others are', async () => {
    const { server, theContract, frodosKey } = await asked()
    await storeAnswer(server.client, theContract, { answer: 'declined' }, frodosKey)
    instead(server, async () => Response.json({ title: 'No room', status: 507 }, { status: 507 }))

    const failed = await storeAnswer(server.client, theContract, { answer: 'declined' }, frodosKey).catch((e) => e)

    expect(failureInWords('Not sent', sam, failed)).toBe('Not sent. sam.dotyou.cloud refused: No room (507)')
  })

  it('that the identity does not send is not kept either', async () => {
    const { server, theContract, frodosKey } = await asked()
    server.noLongerConnected.push(identity)

    const refused = await storeAnswer(server.client, theContract, { answer: 'declined' }, frodosKey).catch((e) => e)

    expect(refused).toBeInstanceOf(NotDone)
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
    expect(answersIn(server)).toEqual([])
    expect([documentsIn(server).length, contractsIn(server)[0].fileId]).toEqual([1, theContract.fileId])
    await expect(deleteAnswer(server.client, answer)).rejects.toThrow()
  })
})
