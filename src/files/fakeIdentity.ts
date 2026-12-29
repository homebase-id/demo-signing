import { createExportedEccPair, readSealKeyId, zkLock, zkSeal } from '@homebase-id/js-lib/auth'
import { ApiType, DotYouClient, InterceptionEncryptionUtil } from '@homebase-id/js-lib/core'
import { base64ToUint8Array, cbcDecrypt, uint8ArrayToBase64 } from '@homebase-id/js-lib/helpers'
import { blake3 } from '@noble/hashes/blake3.js'
import { vi } from 'vitest'
import { appDefinition } from '../appDefinition'
import { frodo } from '../auth/testSupport'
import { drive } from './drive'

/**
 * For tests: an identity's server as far as the app goes, behind the fetch that js-lib asks through when there is
 * no browser. It does what odin-core was read to do, no more. The app's drive is Private and requires hashes: the
 * app's context lists it as zero knowledge, with the app's locked copy of its key; an upload's key header is locked
 * with that key, which is not here, and its payloads carry the hash of their bytes; a payload's stored bytes come
 * whole or as a range, without a key header. A file for others is queued for those it comes with a sealed key header
 * for, and one that comes from another identity is kept with the key header sealed for this one, which the drive's
 * private key opens. Its connections are in the app's circle or not, are added when the app asks, and answer for their
 * own drive of the app. What it was sent is kept as it was sent. It has no route for a file's header: the app is to
 * hand js-lib the one the list gave it. A change of a file names the version it was made from, brings a key header with
 * an IV of its own, and leaves the payloads it does not name. Who sent a file changes or deletes it until this identity has
 * written it. What it sends waits in its outbox, of which its answer says enqueued, until the test sends it on (sendOff): only
 * then does the recipient's server take it, or refuse what is sealed to a key their drive does not have, or from who may not write
 * there. The file's transfer history says what became of it for each, and after a refusal this server fetches the recipient's key
 * anew. One that waited while the file got another key header is given up. A stored file is sent again when the app asks. A payload that
 * was given once is given again under the same address for as long as the test runs, as a browser does with the year the server allows it.
 */

const sharedSecret = Uint8Array.from({ length: 16 }, (_, i) => 100 + i)
// What the owner's devices hold and the server does not: the drive's key, and the app's key that opens its copy of it
const driveKey = Uint8Array.from({ length: 16 }, (_, i) => 200 + i)
const appKey = Uint8Array.from({ length: 16 }, (_, i) => 50 + i)
const zkDriveKeyHeader = 13
const sealedKeyHeader = 12
const json = (bytes: Uint8Array) => JSON.parse(new TextDecoder().decode(bytes))

interface Descriptor {
  payloadKey: string
  contentType: string
  iv: string
  hash?: { algorithm: string; storedHash: string; contentHash: string }
  descriptorContent?: string
  lastModified?: number
}

interface KeyHeader {
  iv: string
  encryptedAesKey: string
  encryptionVersion: number
  type: number
}

// What became of a file for one of those it was sent to
interface Transfer {
  latestTransferStatus: string
  isInOutbox: boolean
  latestSuccessfullyDeliveredVersionTag: string | null
}

export interface KeptUpload {
  fileId: string
  created: number
  versionTag: string
  landedAs?: string // the version the sender's last write gave it: no longer the one it has when this identity wrote it since
  from: string // the identity that sent it, or this one
  appData: { uniqueId?: string; groupId?: string; fileType?: number }
  allowDistribution: boolean
  transitOptions?: {
    recipients: string[]
    recipientKeyHeaders: Record<string, KeyHeader>
    useAppNotification: boolean
    appNotificationOptions: unknown
  }
  outbox: Map<string, KeyHeader> // whom it waits to be sent to, with the key header sealed for them
  history: Map<string, Transfer>
  sentPayloads: string[] // the keys of those that came with the last upload or change
  descriptors: Descriptor[]
  payloads: Map<string, Uint8Array<ArrayBuffer>> // the bytes as they came
  keyHeader: KeyHeader // as it came, base64
  content: string // as it came: encrypted, base64
  accessControlList: unknown
  sentInTheClear: string // the instructions and each part's name: what a server reads without any key
  openedWithTheSharedSecret: string // the metadata part: what a server reads with the key it has
}

export interface FakeConnection {
  odinId: string
  inCircle: boolean // of the app's own circle, which lets them write to the app's drive
  drive?: { publicKeyJwk: string; isZeroKnowledge: boolean; callerMayWrite: boolean } // their own of the app, if they have it
  refusal?: { status: number; title: string } // what comes of asking them instead
}

// The other side of it: an identity that files are sent to
interface Recipient {
  refuses: (keyHeader: KeyHeader) => string | undefined
  receive: (sent: KeptUpload) => boolean
  published: () => FakeConnection['drive']
}
const senders = new WeakMap<KeptUpload, (to: Record<string, Recipient>) => void>()
// What waits in the outbox of whoever stored it goes to these of those it is for
export const sendOff = (file: KeptUpload, to: Record<string, Recipient>) => senders.get(file)!(to)

export const circleId = '5d1c8f0a-8f0e-4b52-9c37-0c7b9f1f6a11'

// The key pair of the drive is given when others are to send to it: they need its public half first
export function fakeIdentity(name = frodo, firstKeyPair = createExportedEccPair()) {
  let driveKeyPair: typeof firstKeyPair
  let published: FakeConnection['drive']
  let sealKeyId: number | undefined
  const takeKeyPair = async (pair: typeof firstKeyPair) => {
    driveKeyPair = pair
    const { publicKeyJwk } = await pair
    published = { publicKeyJwk, isZeroKnowledge: true, callerMayWrite: true }
    sealKeyId = readSealKeyId(await zkSeal(new Uint8Array(1), publicKeyJwk))
  }
  const isReady = takeKeyPair(firstKeyPair)
  const sentAgain: { fileId: string; fileType?: number; recipients: string[]; notification?: string }[] = []
  const files: KeptUpload[] = []
  const connections: FakeConnection[] = []
  const noLongerConnected: string[] = [] // a file for them is stored, and not queued
  const asked: string[] = []
  const signingKeys: Record<string, string> = {} // that other identities publish, by their name
  const inTheBrowser = new Map<string, Response>()
  let writes = 0
  let refusal: { status: number; title: string } | undefined

  let filesStored = 0
  const nextTime = () => 1_800_000_000_000 + filesStored++

  const sealed = async (answer: unknown) =>
    Response.json(await InterceptionEncryptionUtil.encryptData(JSON.stringify(answer), crypto.getRandomValues(new Uint8Array(16)), sharedSecret))
  const problem = (status: number, title: string, errorCode?: string) => Response.json({ title, status, errorCode }, { status })

  // What an upload and a change have in common: the parts of the form, or why it is refused
  async function sentIn(request: Request) {
    const form = await request.formData()
    const part = async (name: string) => new Uint8Array(await (form.get(name) as Blob).arrayBuffer())
    const instructions = json(await part('instructions'))
    const transferIv = base64ToUint8Array(instructions.transferIv)
    const metadata = await cbcDecrypt(await part('metadata'), transferIv, sharedSecret)
    const descriptor = json(metadata)
    const keyHeader: KeyHeader = descriptor.encryptedKeyHeader
    if (keyHeader.type !== zkDriveKeyHeader) return problem(400, 'A zero-knowledge drive takes only key headers locked with its own key')

    writes++
    const descriptors: Descriptor[] = instructions.manifest.PayloadDescriptors.map((one: Descriptor) => ({ ...one, lastModified: writes }))
    const payloads = new Map<string, Uint8Array<ArrayBuffer>>()
    for (const sent of form.getAll('payload') as File[]) {
      const hash = descriptors.find((one) => one.payloadKey === sent.name)?.hash
      const bytes = new Uint8Array(await sent.arrayBuffer())
      if (!/^[a-z0-9_]{8,10}$/.test(sent.name)) return problem(400, `InvalidPayloadKey ${sent.name}`)
      if (!hash) return problem(400, 'PayloadHashRequired')
      if (hash.algorithm !== 'blake3' || base64ToUint8Array(hash.contentHash).length !== 48) return problem(400, 'InvalidPayloadHash')
      if (hash.storedHash !== uint8ArrayToBase64(blake3(bytes))) return problem(400, 'PayloadHashMismatch')
      payloads.set(sent.name, bytes)
    }

    const { fileMetadata } = descriptor
    const { uniqueId, groupId, fileType, content } = fileMetadata.appData
    const kept = {
      versionTag: crypto.randomUUID(),
      appData: { uniqueId, groupId, fileType },
      allowDistribution: fileMetadata.allowDistribution,
      sentPayloads: [...payloads.keys()],
      descriptors,
      payloads,
      keyHeader,
      content,
      accessControlList: fileMetadata.accessControlList,
      sentInTheClear: JSON.stringify(instructions) + (form.getAll('payload') as File[]).map((sent) => sent.name + sent.type),
      openedWithTheSharedSecret: new TextDecoder().decode(metadata),
    }
    return { instructions, kept, versionTag: fileMetadata.versionTag as string | undefined }
  }

  // Who it is queued for. Of who is not connected any more the history says nothing
  function queued(file: KeptUpload, recipients: string[] = [], recipientKeyHeaders: Record<string, KeyHeader> = {}): Record<string, string> {
    senders.set(file, (to) => emptyOutbox(file, to))
    return Object.fromEntries(
      recipients.map((recipient) => {
        const keyHeader = recipientKeyHeaders[recipient]
        const isQueued = keyHeader?.type === sealedKeyHeader && !noLongerConnected.includes(recipient)
        if (isQueued) {
          file.outbox.set(recipient, keyHeader)
          note(file, recipient, { isInOutbox: true })
        } else if (!noLongerConnected.includes(recipient)) note(file, recipient, { isInOutbox: false, latestTransferStatus: 'recipientKeysUnavailable' })
        return [recipient, isQueued ? 'enqueued' : 'enqueuedFailed']
      }),
    )
  }
  const note = ({ history }: KeptUpload, recipient: string, change: Partial<Transfer>) =>
    history.set(recipient, { latestTransferStatus: 'none', isInOutbox: false, latestSuccessfullyDeliveredVersionTag: null, ...history.get(recipient), ...change })

  function emptyOutbox(file: KeptUpload, to: Record<string, Recipient>) {
    for (const [recipient, keyHeader] of [...file.outbox].filter(([who]) => to[who])) {
      file.outbox.delete(recipient)
      const isGivenUp = keyHeader.iv !== file.keyHeader.iv
      const refusal = isGivenUp ? 'recipientKeysUnavailable' : to[recipient].refuses(keyHeader)
      if (refusal && !isGivenUp) {
        const connection = connections.find((one) => one.odinId === recipient)
        if (connection) connection.drive = to[recipient].published()
      }
      const landed = !refusal && to[recipient].receive({ ...file, transitOptions: { ...file.transitOptions!, recipientKeyHeaders: { [recipient]: keyHeader } } })
      const latestTransferStatus = refusal ?? (landed ? 'delivered' : 'recipientIdentityReturnedVersionTagMismatch')
      note(file, recipient, { isInOutbox: false, latestTransferStatus, ...(landed && { latestSuccessfullyDeliveredVersionTag: file.versionTag }) })
    }
  }

  // The answer to an upload or a change
  const stored = (file: KeptUpload): Response =>
    Response.json({
      fileId: file.fileId,
      driveId: 'drive',
      recipientStatus: queued(file, file.transitOptions?.recipients, file.transitOptions?.recipientKeyHeaders),
      newVersionTag: file.versionTag,
    })

  async function sendStored(request: Request, fileId: string): Promise<Response> {
    const file = files.find((one) => one.fileId === fileId)
    if (!file) return problem(400, 'No such file', 'fileNotFound')
    const { recipients, recipientKeyHeaders, appNotificationOptions } = await bodyOf(request)
    if (Object.values(recipientKeyHeaders as Record<string, KeyHeader>).some((one) => one.iv !== file.keyHeader.iv))
      return problem(400, "A key header is sealed under another IV than the file's", 'invalidKeyHeader')
    sentAgain.push({ fileId, fileType: file.appData.fileType, recipients, notification: appNotificationOptions?.unEncryptedMessage })
    return sealed({ recipientStatus: queued(file, recipients, recipientKeyHeaders) })
  }

  function transferHistory(fileId: string): Response | Promise<Response> {
    const file = files.find((one) => one.fileId === fileId)
    if (!file) return problem(404, 'Not found')
    const results = [...file.history].map(([recipient, transfer]) => ({ recipient, lastUpdated: 0, readByRecipientTimestamp: null, ...transfer }))
    return sealed({ originalRecipientCount: results.length, history: { request: { pageNumber: 1, pageSize: 100 }, totalPages: 1, results } })
  }

  async function upload(request: Request): Promise<Response> {
    const sent = await sentIn(request)
    if (sent instanceof Response) return sent
    const transitOptions: KeptUpload['transitOptions'] = sent.instructions.transitOptions
    if (transitOptions?.recipients.includes(name)) return problem(400, "Cannot transfer a file to the sender; what's the point?")

    files.push({ ...sent.kept, fileId: crypto.randomUUID(), created: nextTime(), from: name, transitOptions, outbox: new Map(), history: new Map() })
    return stored(files.at(-1)!)
  }

  // The payloads that do not come with it stay as they are
  async function change(request: Request, fileId: string): Promise<Response> {
    const sent = await sentIn(request)
    if (sent instanceof Response) return sent
    const file = files.find((one) => one.fileId === fileId)
    if (!file) return problem(400, 'Cannot resolve file', 'invalidFile')
    if (!sent.versionTag) return problem(400, 'Missing version tag for update operation', 'missingVersionTag')
    if (sent.versionTag !== file.versionTag) return problem(400, `Mismatching version tag ${sent.versionTag}`, 'versionTagMismatch')
    if (sent.kept.keyHeader.iv === file.keyHeader.iv) return problem(400, 'The IV must be a new one')

    const { recipients, recipientKeyHeaders, useAppNotification, appNotificationOptions } = sent.instructions
    if (recipients.includes(name)) return problem(400, "Cannot transfer a file to the sender; what's the point?")
    const { descriptors, payloads } = sent.kept
    Object.assign(file, sent.kept, {
      transitOptions: { recipients, recipientKeyHeaders, useAppNotification, appNotificationOptions },
      descriptors: file.descriptors.map((one) => descriptors.find((other) => other.payloadKey === one.payloadKey) ?? one),
      payloads: new Map([...file.payloads, ...payloads]),
    })
    return stored(file)
  }

  // What the other identity's server sends on: the file as it is stored there, with the key header sealed for this one. A
  // copy that is here already is changed, unless this identity has written it
  function receive(sent: KeptUpload): boolean {
    const here = copyOf(sent)
    if (here && here.versionTag !== here.landedAs) return false
    const received = {
      ...sent,
      payloads: new Map(sent.payloads),
      fileId: here?.fileId ?? crypto.randomUUID(),
      created: here?.created ?? nextTime(), // by its own clock
      landedAs: sent.versionTag,
      transitOptions: undefined,
      outbox: new Map(),
      history: new Map(),
      keyHeader: sent.transitOptions!.recipientKeyHeaders[name],
    }
    if (here) Object.assign(here, received)
    else files.push(received)
    return true
  }
  function refuses(keyHeader: KeyHeader): string | undefined {
    if (!published?.callerMayWrite) return 'recipientIdentityReturnedAccessDenied'
    return readSealKeyId(keyHeader.encryptedAesKey) === sealKeyId ? undefined : 'recipientIdentityReturnedSealedToUnknownKey'
  }

  // The app is gone, and its drive with it; installed again it has a new one. A browser that is signed in to it fetches the key
  // anew (refreshZkDriveKeys)
  const uninstall = () => {
    files.length = 0
    published = undefined
  }
  const installAnew = async () => {
    uninstall()
    await takeKeyPair(createExportedEccPair())
  }

  const copyOf = (sent: KeptUpload) => files.find((one) => one.from === sent.from && one.appData.uniqueId === sent.appData.uniqueId)

  // Who sent it takes it away
  function takenBack(sent: KeptUpload) {
    const here = copyOf(sent)
    if (here && here.versionTag === here.landedAs) files.splice(files.indexOf(here), 1)
  }

  function hardDelete(fileId: string): Response {
    const at = files.findIndex((one) => one.fileId === fileId)
    if (at < 0) return problem(400, 'No such file', 'fileNotFound')
    files.splice(at, 1)
    return new Response()
  }

  // The app's grant of its drive: the drive's key locked with the app's key, for a device that holds that one
  const context = async () =>
    sealed({
      permissionContext: {
        permissionGroups: [
          {
            driveGrants: [
              {
                permissionedDrive: { drive, permission: 'readWrite' },
                isZeroKnowledge: true,
                zkAppKeyEncryptedStorageKey: await zkLock(driveKey, appKey),
                zkStorageKeyEncryptedWriteOnlyPrivateKey: await zkLock((await driveKeyPair).privateKeyPkcs8, driveKey),
              },
            ],
          },
        ],
      },
    })

  const opened = async ({ iv, data }: { iv: string; data: string }) => cbcDecrypt(base64ToUint8Array(data), base64ToUint8Array(iv), sharedSecret)
  // A body, and the query of an address, come locked with the shared secret
  const bodyOf = async (request: Request) => json(await opened(await request.json()))
  const queryOf = async (url: string) =>
    new URLSearchParams(new TextDecoder().decode(await opened(JSON.parse(new URL(url).searchParams.get('ss')!))))

  // Those who may join the app's circle and are not in it; no circle is named when there is nobody to add
  async function candidates(request: Request): Promise<Response> {
    if ((await queryOf(request.url)).get('appId') !== appDefinition.id) return problem(403, 'An app may ask only about itself')
    const toAdd = connections.filter((one) => !one.inCircle).map(({ odinId }) => ({ odinId, reviewedAt: null }))
    return sealed(toAdd.length ? [{ circleId, circleName: 'Signing demo', grantOn: 'connect', candidates: toAdd }] : [])
  }

  async function addMany(request: Request): Promise<Response> {
    const { circleId: asked, odinIds } = await bodyOf(request)
    if (asked !== circleId) return problem(400, 'Circle does not exist')
    const added = connections.filter((one) => !one.inCircle && odinIds.includes(one.odinId))
    for (const one of added) one.inCircle = true
    return sealed({ enrolled: added.length, deposited: 0, skipped: odinIds.length - added.length, outcomes: [] })
  }

  // A page of them, newest first, and where the next one starts when there is one
  async function connected(request: Request): Promise<Response> {
    const asked = await queryOf(request.url)
    const from = Number(asked.get('cursor') ?? 0)
    const end = from + Number(asked.get('count'))
    const results = connections.slice(from, end).map(({ odinId }) => ({ odinId, status: 'connected' }))
    return sealed({ results, cursor: end < connections.length ? String(end) : null })
  }

  function publicKey(odinId: string): Response | Promise<Response> {
    const { drive: theirs, refusal: refused } = connections.find((one) => one.odinId === odinId) ?? {}
    if (refused) return problem(refused.status, refused.title)
    return theirs ? sealed(theirs) : problem(400, `${odinId} has no drive at /apps/signing-demo/drives/contracts`, 'invalidDrive')
  }

  async function query(request: Request): Promise<Response> {
    const { queryParams, resultOptionsRequest: options } = await bodyOf(request)
    const from = Number(options.cursorState ?? 0)
    const { fileType, groupId, clientUniqueIdAtLeastOne: uniqueId } = queryParams
    const asked = files.filter(
      ({ appData }) =>
        (!fileType || fileType.includes(appData.fileType)) &&
        (!groupId || groupId.includes(appData.groupId)) &&
        (!uniqueId || uniqueId.includes(appData.uniqueId)),
    )
    const page = asked.toReversed().slice(from, from + options.maxRecords)

    return sealed({
      cursorState: String(from + page.length),
      includeMetadataHeader: true,
      searchResults: page.map((file) => ({
        fileId: file.fileId,
        fileState: 'active',
        // As it is stored, not locked again with the shared secret; the server names the type
        sharedSecretEncryptedKeyHeader: { ...file.keyHeader, type: file.keyHeader.type === sealedKeyHeader ? 'sealed' : 'zkDrive' },
        fileMetadata: {
          created: file.created,
          isEncrypted: true,
          senderOdinId: file.from,
          versionTag: file.versionTag,
          appData: { ...file.appData, content: file.content },
          payloads: file.descriptors.map((one) => ({
            key: one.payloadKey,
            contentType: one.contentType,
            iv: one.iv,
            lastModified: one.lastModified,
            bytesWritten: file.payloads.get(one.payloadKey)!.length,
          })),
        },
      })),
    })
  }

  // A length of 0 is to the end, as the server's route has it; the answer carries no key header
  function payload(fileId: string, key: string, start = 0, length = 0): Response {
    const file = files.find((one) => one.fileId === fileId)
    const stored = file?.payloads.get(key)
    const descriptor = file?.descriptors.find((one) => one.payloadKey === key)
    if (!stored || !descriptor) return problem(404, 'Not found')

    return new Response(stored.slice(start, length ? start + length : undefined), {
      headers: { payloadencrypted: 'True', decryptedcontenttype: descriptor.contentType },
    })
  }

  // What the browser has under an address, its query included, it does not ask for again
  function fromTheBrowser(address: string, ask: () => Response): Response {
    const answer = inTheBrowser.get(address) ?? ask()
    if (answer.ok) inTheBrowser.set(address, answer)
    return answer.clone()
  }

  const fetch = async (input: Request | string | URL, init?: RequestInit): Promise<Response> => {
    const request = input instanceof Request ? input : new Request(input, init)
    const { pathname: path, hostname } = new URL(request.url)
    asked.push(`${request.method} ${path}`)
    if (refusal) return problem(refusal.status, refusal.title)
    if (path.endsWith('/public/keys/signing'))
      return hostname in signingKeys ? Response.json({ publicKeyJwk: signingKeys[hostname] }) : problem(404, 'No signing key', 'notFound')
    if (path === '/api/v2/auth/context') return context()
    if (path === '/api/v2/connections/circles/enrollment-candidates') return candidates(request)
    if (path === '/api/v2/connections/circles/add-many') return addMany(request)
    if (path === '/api/v2/connections/connected') return connected(request)
    const peer = path.match(/^\/api\/v2\/peer\/([^/]+)\/apps\/signing-demo\/drives\/contracts\/public-key$/)
    if (peer) return publicKey(peer[1])

    const route = path.match(/^\/api\/v2\/drives\/[0-9a-f]{32}\/files(?:\/(query-batch)|\/([0-9a-f-]{36})(?:\/(hard-delete|send|transfer-history)|\/payload\/(\w+)(?:\/(\d+)\/(\d+))?)?)?$/)
    if (!route) return problem(404, `No route ${path}`)
    const [, isQuery, fileId, what, key, start, length] = route
    if (isQuery) return query(request)
    if (what === 'send') return sendStored(request, fileId)
    if (what === 'transfer-history') return transferHistory(fileId)
    if (what) return hardDelete(fileId)
    if (key) return fromTheBrowser(request.url, () => payload(fileId, key, start ? Number(start) : undefined, length ? Number(length) : undefined))
    if (fileId) return request.method === 'PATCH' ? change(request, fileId) : problem(405, `No ${request.method} of a file`)
    return upload(request)
  }
  vi.stubGlobal('fetch', fetch)

  return {
    files,
    connections,
    noLongerConnected,
    signingKeys,
    receive,
    refuses,
    published: () => published,
    letWrite: (callerMayWrite: boolean) => void (published = published && { ...published, callerMayWrite }),
    uninstall,
    installAnew,
    sentAgain,
    isReady,
    takenBack,
    fetch,
    asked,
    client: new DotYouClient({ api: ApiType.App, hostIdentity: name, sharedSecret, headers: { bx0900: 'the token' } }),
    refuseWith: (status: number, title: string) => void (refusal = { status, title }),
    sharedSecret,
    appKey,
    driveKey,
  }
}
