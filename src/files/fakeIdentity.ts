import { ApiType, DotYouClient } from '@homebase-id/js-lib/core'
import { base64ToUint8Array, cbcDecrypt, cbcEncrypt, uint8ArrayToBase64 } from '@homebase-id/js-lib/helpers'
import { blake3 } from '@noble/hashes/blake3.js'
import { vi } from 'vitest'
import { joined } from './testSupport'

/**
 * For tests: an identity's server as far as the app's drive goes, behind the fetch that js-lib asks through when
 * there is no browser. It does what odin-core was read to do, no more: it takes an upload whose payloads carry the
 * hash of their bytes, lists the files, and gives a payload's stored bytes whole or as a range, with the key header
 * of that payload. What it was sent is kept as it was sent.
 */

export const identity = 'frodo.dotyou.cloud'
const sharedSecret = Uint8Array.from({ length: 16 }, (_, i) => 100 + i)
const utf8 = new TextEncoder()
const json = (bytes: Uint8Array) => JSON.parse(new TextDecoder().decode(bytes))

interface Descriptor {
  payloadKey: string
  contentType: string
  iv: string
  hash?: { algorithm: string; storedHash: string; contentHash: string }
  descriptorContent?: string
}

export interface StoredFile {
  fileId: string
  created: number
  descriptors: Descriptor[]
  payloads: Map<string, Uint8Array> // the bytes as they came
  fileKey: Uint8Array
  fileIv: Uint8Array
  content: string // as it came: encrypted, base64
  accessControlList: unknown
  sentInTheClear: string // the instructions and each part's name: what a server reads without any key
}

export function fakeIdentity() {
  const files: StoredFile[] = []
  const asked: string[] = []
  let refusal: { status: number; title: string } | undefined

  const sealed = async (answer: unknown) => {
    const iv = crypto.getRandomValues(new Uint8Array(16))
    const data = await cbcEncrypt(utf8.encode(JSON.stringify(answer)), iv, sharedSecret)
    return Response.json({ iv: uint8ArrayToBase64(iv), data: uint8ArrayToBase64(data) })
  }
  const problem = (status: number, title: string) => Response.json({ title, status }, { status })

  async function upload(request: Request): Promise<Response> {
    const form = await request.formData()
    const part = async (name: string) => new Uint8Array(await (form.get(name) as Blob).arrayBuffer())
    const instructions = json(await part('instructions'))
    const transferIv = base64ToUint8Array(instructions.transferIv)
    const descriptor = json(await cbcDecrypt(await part('metadata'), transferIv, sharedSecret))
    const keyHeader = await cbcDecrypt(base64ToUint8Array(descriptor.encryptedKeyHeader.encryptedAesKey), transferIv, sharedSecret)

    const descriptors: Descriptor[] = instructions.manifest.PayloadDescriptors
    const payloads = new Map<string, Uint8Array>()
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
      fileKey: keyHeader.subarray(16),
      fileIv: keyHeader.subarray(0, 16),
      content: descriptor.fileMetadata.appData.content,
      accessControlList: descriptor.fileMetadata.accessControlList,
      sentInTheClear: JSON.stringify(instructions) + (form.getAll('payload') as File[]).map((sent) => sent.name + sent.type),
    })
    return Response.json({ fileId: files.at(-1)!.fileId, driveId: 'drive', recipientStatus: {}, newVersionTag: 'tag' })
  }

  // The key and IV of the file, or of one of its payloads, locked with the shared secret as the server sends them
  async function keyHeaderOf(file: StoredFile, iv: Uint8Array) {
    const headerIv = crypto.getRandomValues(new Uint8Array(16))
    return { iv: headerIv, encryptedAesKey: await cbcEncrypt(joined([iv, file.fileKey]), headerIv, sharedSecret) }
  }

  async function query(request: Request): Promise<Response> {
    const { iv, data } = await request.json()
    const { resultOptionsRequest: options } = json(await cbcDecrypt(base64ToUint8Array(data), base64ToUint8Array(iv), sharedSecret))
    const from = Number(options.cursorState ?? 0)
    const page = files.toReversed().slice(from, from + options.maxRecords)

    return sealed({
      cursorState: String(from + page.length),
      includeMetadataHeader: true,
      searchResults: await Promise.all(
        page.map(async (file) => {
          const { iv, encryptedAesKey } = await keyHeaderOf(file, file.fileIv)
          return {
            fileId: file.fileId,
            fileState: 'active',
            sharedSecretEncryptedKeyHeader: {
              iv: uint8ArrayToBase64(iv),
              encryptedAesKey: uint8ArrayToBase64(encryptedAesKey),
              encryptionVersion: 1,
              type: 'aes',
            },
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
          }
        }),
      ),
    })
  }

  // A length of 0 is to the end, as the server's route has it
  async function payload(fileId: string, key: string, start = 0, length = 0): Promise<Response> {
    const file = files.find((one) => one.fileId === fileId)
    const stored = file?.payloads.get(key)
    const descriptor = file?.descriptors.find((one) => one.payloadKey === key)
    if (!file || !stored || !descriptor) return problem(404, 'Not found')

    const { iv, encryptedAesKey } = await keyHeaderOf(file, base64ToUint8Array(descriptor.iv))
    return new Response(stored.slice(start, length ? start + length : undefined), {
      headers: {
        payloadencrypted: 'True',
        decryptedcontenttype: descriptor.contentType,
        sharedsecretencryptedheader64: uint8ArrayToBase64(joined([iv, encryptedAesKey, Uint8Array.of(1, 0, 0, 0)])),
      },
    })
  }

  vi.stubGlobal('fetch', async (input: Request | string | URL, init?: RequestInit): Promise<Response> => {
    const request = input instanceof Request ? input : new Request(input, init)
    const path = new URL(request.url).pathname
    asked.push(`${request.method} ${path}`)
    if (refusal) return problem(refusal.status, refusal.title)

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
  }
}
