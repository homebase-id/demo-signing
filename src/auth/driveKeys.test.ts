import { createEccPair, saveEccKey } from '@homebase-id/js-lib/auth'
import { getZkDriveKey } from '@homebase-id/js-lib/core'
import { uint8ArrayToBase64 } from '@homebase-id/js-lib/helpers'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { signedFilesDrive } from '../appDefinition'
import { hex, signerWithANewKey } from '../envelope/testSupport'
import { listSignings, storeSigning } from '../files/drive'
import { fakeIdentity } from '../files/fakeIdentity'
import { failureInWords } from '../files/refusal'
import { signAndStore } from '../sign/signFiles'
import { finalize, frodo, location } from './testSupport'

// A sign-in to an identity that answers: the keys of the app's drive from the sign-in to a stored file, through
// js-lib as it is. Only the exchange that ends a sign-in is not the identity's own
const { tokenExchange } = vi.hoisted(() => ({ tokenExchange: vi.fn() }))
vi.mock('@homebase-id/js-lib/auth', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@homebase-id/js-lib/auth')>()),
  logout: async () => {},
  finalizeAuthentication: tokenExchange,
}))

const kept = new Map<string, string>()
vi.stubGlobal('localStorage', {
  getItem: (name: string) => kept.get(name) ?? null,
  setItem: (name: string, value: string) => void kept.set(name, value),
  removeItem: (name: string) => void kept.delete(name),
})
vi.stubGlobal('window', { localStorage, location })

const { clientFor, logout, startUp } = await import('./auth')

const drive = { alias: signedFilesDrive.alias, type: signedFilesDrive.type }
const answerOfFrodo = `?identity=${frodo}&public_key=eyJrdHkiOiJFQyJ9&salt=c2FsdA%3D%3D&state=`

const signIn = async (server: ReturnType<typeof fakeIdentity>) => {
  await saveEccKey(await createEccPair())
  tokenExchange.mockResolvedValue({ clientAuthToken: 'the token', sharedSecret: uint8ArrayToBase64(server.sharedSecret), zkAppKey: server.appKey })
  return startUp(finalize, answerOfFrodo)
}
const signAFile = async () => signAndStore([new File(['a'], 'a.txt')], await signerWithANewKey(frodo), (upload) => storeSigning(clientFor(frodo), upload))

beforeEach(() => {
  kept.clear()
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe("the key of the app's drive", () => {
  it('is asked for once, at the sign-in, and kept locked where the key of the app is kept', async () => {
    const server = fakeIdentity()

    expect(await signIn(server)).toEqual({ identity: frodo })

    expect(server.asked).toEqual(['GET /api/v2/auth/context'])
    expect([...kept.keys()].sort()).toEqual(['APSS', 'BX0900', 'identity', 'zk-app-key', 'zk-drives'])
    expect(kept.get('zk-drives'), 'locked: the key itself is not kept').not.toContain(uint8ArrayToBase64(server.driveKey))
    expect(hex((await getZkDriveKey(drive))!.driveKey!), 'js-lib opens it with the key of the app').toBe(hex(server.driveKey))
  })

  it('locks the key of a file that is stored after the sign-in, and opens the file again when it is listed', async () => {
    const server = fakeIdentity()
    await signIn(server)

    await signAFile()

    expect(server.files[0].keyHeader.type).toBe(13)
    expect((await listSignings(clientFor(frodo))).map((signing) => signing.files)).toEqual([
      [{ key: 'file0001', name: 'a.txt', size: 1, type: '', storedLength: 16 }],
    ])
  })

  it('is not asked for when a page loads: the page asks the identity nothing', async () => {
    const server = fakeIdentity()
    await signIn(server)
    server.asked.length = 0

    expect(await startUp('/', '')).toEqual({ identity: frodo })

    expect(server.asked).toEqual([])
  })

  it('is forgotten at the sign-out, with the key of the app', async () => {
    await signIn(fakeIdentity())

    await logout(frodo)

    expect([...kept.keys()]).toEqual(['identity'])
  })

  it('is not there when the identity did not give it at the sign-in: signed in all the same, and storing says to sign out and in again', async () => {
    const server = fakeIdentity()
    server.refuseWith(503, 'Service Unavailable')
    expect(await signIn(server)).toEqual({ identity: frodo })
    server.asked.length = 0

    const refused = await signAFile().catch((e) => e)

    expect(failureInWords('Not stored', frodo, refused)).toBe(
      'Not stored. This browser does not hold the key to your signed files. Sign out and sign in again.',
    )
    expect(server.asked).toEqual([])
  })
})
