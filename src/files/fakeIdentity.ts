import { zkLock } from '@homebase-id/js-lib/auth'
import { ApiType, DotYouClient, InterceptionEncryptionUtil, refreshZkDriveKeys, saveZkAppKey } from '@homebase-id/js-lib/core'
import { base64ToUint8Array, cbcDecrypt, uint8ArrayToBase64 } from '@homebase-id/js-lib/helpers'
import { blake3 } from '@noble/hashes/blake3.js'
import { vi } from 'vitest'
import { signedFilesDrive } from '../appDefinition'
import '../auth/auth' // the app keeps its keys in localStorage
import { identity } from './testSupport'

/**
 * For tests: an identity's server as far as the app goes, behind the fetch that js-lib asks through when there is
 * no browser. It does what odin-core was read to do, no more. The app's drive is Private and requires hashes: the
 * app's context lists it as zero knowledge, with the app's locked copy of its key; an upload's key header is locked
 * with that key, which is not here, and its payloads carry the hash of their bytes; a payload's stored bytes come
 * whole or as a range, without a key header. What it was sent is kept as it was sent. It has no route for a file's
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

export function fakeIdentity() {
  const files: KeptUpload[] = []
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
    // All that can be checked of it: nobody here can open it
    if (keyHeader.encryptionVersion !== 1 || base64ToUint8Array(keyHeader.encryptedAesKey).length !== 48)
      return problem(400, 'The zero-knowledge drive key header is malformed')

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
                permissionedDrive: { drive: { alias: signedFilesDrive.alias, type: signedFilesDrive.type }, permission: 'readWrite' },
                isZeroKnowledge: true,
                zkAppKeyEncryptedStorageKey: await zkLock(driveKey, appKey),
              },
            ],
          },
        ],
      },
    })

  async function query(request: Request): Promise<Response> {
    const { iv, data } = await request.json()
    const { resultOptionsRequest: options } = json(await cbcDecrypt(base64ToUint8Array(data), base64ToUint8Array(iv), sharedSecret))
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

  // A length of 0 is to the end, as the server's route has it, and a range that runs past the end stops there. The
  // answer carries no key header: the file's own, which the client has, opens every payload
  function payload(fileId: string, key: string, start = 0, length = 0): Response {
    const file = files.find((one) => one.fileId === fileId)
    const stored = file?.payloads.get(key)
    const descriptor = file?.descriptors.find((one) => one.payloadKey === key)
    if (!file || !stored || !descriptor) return problem(404, 'Not found')
    if (start >= stored.length) return problem(416, `Range start ${start} >= payload size ${stored.length}`)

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

    const route = path.match(/^\/api\/v2\/drives\/[0-9a-f]{32}\/files(?:\/(query-batch)|\/([0-9a-f-]{36})\/payload\/(\w+)(?:\/(\d+)\/(\d+))?)?$/)
    if (!route) return problem(404, `No route ${path}`)
    const [, isQuery, fileId, key, start, length] = route
    if (isQuery) return query(request)
    if (fileId) return payload(fileId, key, start ? Number(start) : undefined, length ? Number(length) : undefined)
    return upload(request)
  })

  return {
    files,
    asked,
    client: new DotYouClient({ api: ApiType.App, hostIdentity: identity, sharedSecret, headers: { bx0900: 'the token' } }),
    refuseWith: (status: number, title: string) => void (refusal = { status, title }),
    // What a sign-in hands the browser, and what no request carries
    sharedSecret,
    appKey,
    driveKey,
  }
}

// The identity, and this browser as a sign-in leaves it: the app's key and the locked keys of its drives are kept
export async function signedInBrowser() {
  const server = fakeIdentity()
  const kept = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (name: string) => kept.get(name) ?? null,
    setItem: (name: string, value: string) => void kept.set(name, value),
    removeItem: (name: string) => void kept.delete(name),
  })
  await saveZkAppKey(server.appKey)
  await refreshZkDriveKeys(server.client)
  server.asked.length = 0
  return { ...server, kept }
}
