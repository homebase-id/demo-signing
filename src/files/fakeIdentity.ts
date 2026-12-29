import { zkLock } from '@homebase-id/js-lib/auth'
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
 * whole or as a range, without a key header. Its connections are in the app's circle or not, and are added when the app
 * asks. What it was sent is kept as it was sent. It has no route for a file's
 * header: the app is to hand js-lib the one the list gave it.
 */

const sharedSecret = Uint8Array.from({ length: 16 }, (_, i) => 100 + i)
// What the owner's devices hold and the server does not: the drive's key, and the app's key that opens its copy of it
const driveKey = Uint8Array.from({ length: 16 }, (_, i) => 200 + i)
const appKey = Uint8Array.from({ length: 16 }, (_, i) => 50 + i)
const zkDriveKeyHeader = 13
const json = (bytes: Uint8Array) => JSON.parse(new TextDecoder().decode(bytes))

interface Descriptor {
  payloadKey: string
  contentType: string
  iv: string
  hash?: { algorithm: string; storedHash: string; contentHash: string }
  descriptorContent?: string
}

export interface KeptUpload {
  fileId: string
  created: number
  descriptors: Descriptor[]
  payloads: Map<string, Uint8Array<ArrayBuffer>> // the bytes as they came
  keyHeader: { iv: string; encryptedAesKey: string; encryptionVersion: number; type: number } // as it came, base64
  content: string // as it came: encrypted, base64
  accessControlList: unknown
  sentInTheClear: string // the instructions and each part's name: what a server reads without any key
  openedWithTheSharedSecret: string // the metadata part: what a server reads with the key it has
}

export interface FakeConnection {
  odinId: string
  inCircle: boolean // of the app's own circle, which lets them write to the app's drive
}

export const circleId = '5d1c8f0a-8f0e-4b52-9c37-0c7b9f1f6a11'

export function fakeIdentity() {
  const files: KeptUpload[] = []
  const connections: FakeConnection[] = []
  const asked: string[] = []
  let refusal: { status: number; title: string } | undefined

  const sealed = async (answer: unknown) =>
    Response.json(await InterceptionEncryptionUtil.encryptData(JSON.stringify(answer), crypto.getRandomValues(new Uint8Array(16)), sharedSecret))
  const problem = (status: number, title: string) => Response.json({ title, status }, { status })

  async function upload(request: Request): Promise<Response> {
    const form = await request.formData()
    const part = async (name: string) => new Uint8Array(await (form.get(name) as Blob).arrayBuffer())
    const instructions = json(await part('instructions'))
    const transferIv = base64ToUint8Array(instructions.transferIv)
    const metadata = await cbcDecrypt(await part('metadata'), transferIv, sharedSecret)
    const descriptor = json(metadata)
    const keyHeader: KeptUpload['keyHeader'] = descriptor.encryptedKeyHeader
    if (keyHeader.type !== zkDriveKeyHeader) return problem(400, 'A zero-knowledge drive takes only key headers locked with its own key')

    const descriptors: Descriptor[] = instructions.manifest.PayloadDescriptors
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

    files.push({
      fileId: crypto.randomUUID(),
      created: 1_800_000_000_000 + files.length,
      descriptors,
      payloads,
      keyHeader,
      content: descriptor.fileMetadata.appData.content,
      accessControlList: descriptor.fileMetadata.accessControlList,
      sentInTheClear: JSON.stringify(instructions) + (form.getAll('payload') as File[]).map((sent) => sent.name + sent.type),
      openedWithTheSharedSecret: new TextDecoder().decode(metadata),
    })
    return Response.json({ fileId: files.at(-1)!.fileId, driveId: 'drive', recipientStatus: {}, newVersionTag: 'tag' })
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

  async function query(request: Request): Promise<Response> {
    const { resultOptionsRequest: options } = await bodyOf(request)
    const from = Number(options.cursorState ?? 0)
    const page = files.toReversed().slice(from, from + options.maxRecords)

    return sealed({
      cursorState: String(from + page.length),
      includeMetadataHeader: true,
      searchResults: page.map((file) => ({
        fileId: file.fileId,
        fileState: 'active',
        // As it is stored, not locked again with the shared secret; the server names the type
        sharedSecretEncryptedKeyHeader: { ...file.keyHeader, type: 'zkDrive' },
        fileMetadata: {
          created: file.created,
          isEncrypted: true,
          appData: { content: file.content },
          payloads: file.descriptors.map((one) => ({
            key: one.payloadKey,
            contentType: one.contentType,
            iv: one.iv,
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

  vi.stubGlobal('fetch', async (input: Request | string | URL, init?: RequestInit): Promise<Response> => {
    const request = input instanceof Request ? input : new Request(input, init)
    const path = new URL(request.url).pathname
    asked.push(`${request.method} ${path}`)
    if (refusal) return problem(refusal.status, refusal.title)
    if (path === '/api/v2/auth/context') return context()
    if (path === '/api/v2/connections/circles/enrollment-candidates') return candidates(request)
    if (path === '/api/v2/connections/circles/add-many') return addMany(request)

    const route = path.match(/^\/api\/v2\/drives\/[0-9a-f]{32}\/files(?:\/(query-batch)|\/([0-9a-f-]{36})\/payload\/(\w+)(?:\/(\d+)\/(\d+))?)?$/)
    if (!route) return problem(404, `No route ${path}`)
    const [, isQuery, fileId, key, start, length] = route
    if (isQuery) return query(request)
    if (fileId) return payload(fileId, key, start ? Number(start) : undefined, length ? Number(length) : undefined)
    return upload(request)
  })

  return {
    files,
    connections,
    asked,
    client: new DotYouClient({ api: ApiType.App, hostIdentity: frodo, sharedSecret, headers: { bx0900: 'the token' } }),
    refuseWith: (status: number, title: string) => void (refusal = { status, title }),
    sharedSecret,
    appKey,
    driveKey,
  }
}
