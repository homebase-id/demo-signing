import { refreshZkDriveKeys, saveZkAppKey, type DotYouClient, type PayloadFileWithManualEncryption } from '@homebase-id/js-lib/core'
import { cbcDecrypt } from '@homebase-id/js-lib/helpers'
import { blake3 } from '@noble/hashes/blake3.js'
import { vi } from 'vitest'
import '../auth/auth' // the app keeps its keys in localStorage
import { stubLocalStorage } from '../auth/testSupport'
import { readSignedEnvelope } from '../envelope'
import { hex, signerWithANewKey, utf8 } from '../envelope/testSupport'
import { signAndSend, type NewContract, type SendingStep } from '../contracts/signAndSend'
import { answerFileType } from './answerFile'
import { pieceLength } from './encryptPayload'
import { fakeIdentity, type KeptUpload } from './fakeIdentity'
import { contractFileType, envelopeKey, type Contract } from './contractFile'
import { documentsFileType } from './documentsFile'
import { readList, type ContractUpload } from './drive'

// What the tests of the files share

export const identity = 'frodo.dotyou.cloud'

export const bytesOfLength = (length: number) => Uint8Array.from({ length }, (_, i) => (i * 31 + (i >> 8)) % 251)

export const blobBytes = async (blob: Blob) => new Uint8Array(await blob.arrayBuffer())

// For comparing bytes too many to print: a failed test shows two short texts
export const print = (bytes: Uint8Array) => `${bytes.length} bytes, BLAKE3 ${hex(blake3(bytes))}`

export { storedLengthOf } from './readPayload'

export const opened = async (payload: Pick<PayloadFileWithManualEncryption, 'payload' | 'iv'>, fileKey: Uint8Array) =>
  cbcDecrypt(await blobBytes(payload.payload), payload.iv, fileKey)

// Two pieces and a rest, so a read of it has a first, a middle and a last range
export const contract = bytesOfLength(2 * pieceLength + 1025)
export const annex = utf8('Annex: one second breakfast.\n')
export const theFiles = () => [
  new File([contract], 'Contract with Sam.pdf', { type: 'application/pdf' }),
  new File([annex], 'annex.txt', { type: 'text/plain' }),
]

export const sam = 'sam.dotyou.cloud'
export const merry = 'merry.dotyou.cloud'
export const newContract = (change: Partial<NewContract> = {}): NewContract => ({
  title: 'A contract with Sam',
  message: 'Please sign before Friday.',
  deadline: '2026-12-31T22:59:59Z',
  signers: [identity, sam],
  files: theFiles(),
  ...change,
})

// A contract of Frodo's with Sam as it is read back, for what goes by its content alone
export const storedContract = (change: Partial<Contract> = {}): Contract => ({
  fileId: 'a-file-id',
  uniqueId: 'a-unique-id',
  versionTag: 'a-version-tag',
  created: 0,
  from: identity,
  title: 'A contract with Sam',
  message: '',
  signers: [identity, sam],
  signed: [identity],
  files: [],
  header: { fileMetadata: {}, sharedSecretEncryptedKeyHeader: undefined },
  ...change,
})

// The signed envelope that goes up with the contract
export const envelopeOf = async ({ contract: { fileKey, payloads } }: ContractUpload) =>
  readSignedEnvelope(await opened(payloads.find((payload) => payload.key === envelopeKey)!, fileKey))

// Signed with a key made now, and handed to a store that only keeps what it is given
export async function signedIntoAStore(change: Partial<NewContract> = {}) {
  const signer = await signerWithANewKey(identity)
  const uploads: ContractUpload[] = []
  const steps: SendingStep[] = []
  await signAndSend(newContract(change), identity, signer, async (upload) => void uploads.push(upload), (step) => steps.push(step))
  return { signer, signed: await envelopeOf(uploads[0]), uploads, steps }
}

// The files a drive holds, of each kind, the oldest first
export const contractsIn = ({ files }: { files: KeptUpload[] }) => files.filter((file) => file.appData.fileType === contractFileType)
export const documentsIn = ({ files }: { files: KeptUpload[] }) => files.filter((file) => file.appData.fileType === documentsFileType)
export const answersIn = ({ files }: { files: KeptUpload[] }) => files.filter((file) => file.appData.fileType === answerFileType)

export const listContracts = async (client: DotYouClient) => (await readList(client)).contracts
export const listAnswers = async (client: DotYouClient) => (await readList(client)).answers

// The identity, and this browser as a sign-in leaves it: the app's key and the locked keys of its drives are kept
export async function signedInBrowser(...asIdentity: Parameters<typeof fakeIdentity>) {
  const server = fakeIdentity(...asIdentity)
  const kept = stubLocalStorage()
  await server.isReady
  await saveZkAppKey(server.appKey)
  await refreshZkDriveKeys(server.client)
  server.asked.length = 0
  // For a test with two of them: the browser is this identity's again
  const here = () => {
    vi.stubGlobal('fetch', server.fetch)
    stubLocalStorage(kept)
  }
  // Signed in again, to the app as it was installed again
  const installAnew = async () => {
    await server.installAnew()
    here()
    await refreshZkDriveKeys(server.client)
  }
  return { ...server, installAnew, kept, here }
}
