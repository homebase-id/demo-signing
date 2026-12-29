import { createEccPair, saveEccKey } from '@homebase-id/js-lib/auth'
import { getZkDriveKey } from '@homebase-id/js-lib/core'
import { uint8ArrayToBase64 } from '@homebase-id/js-lib/helpers'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { contractsDrive } from '../appDefinition'
import { signAndSend } from '../contracts/signAndSend'
import { hex, signerWithANewKey } from '../envelope/testSupport'
import { storeContract } from '../files/drive'
import { fakeIdentity } from '../files/fakeIdentity'
import { listContracts } from '../files/testSupport'
import { NoDriveKey } from '../files/refusal'
import { answerOf, finalize, frodo, location, stubLocalStorage } from './testSupport'

// A sign-in to an identity that answers: the keys of the app's drive from the sign-in to a stored file, through
// js-lib as it is. Only the exchange that ends a sign-in is not the identity's own
const { tokenExchange } = vi.hoisted(() => ({ tokenExchange: vi.fn() }))
vi.mock('@homebase-id/js-lib/auth', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@homebase-id/js-lib/auth')>()),
  logout: async () => {},
  finalizeAuthentication: tokenExchange,
}))

const kept = stubLocalStorage()
vi.stubGlobal('window', { localStorage, location })

const { clientFor, logout, startUp } = await import('./auth')

const signIn = async (server: ReturnType<typeof fakeIdentity>) => {
  await saveEccKey(await createEccPair())
  tokenExchange.mockResolvedValue({ clientAuthToken: 'the token', sharedSecret: uint8ArrayToBase64(server.sharedSecret), zkAppKey: server.appKey })
  return startUp(finalize, answerOf(frodo))
}
const signAFile = async () => {
  const contract = { title: 'A', message: '', signers: [frodo], files: [new File(['a'], 'a.txt')] }
  return signAndSend(contract, frodo, await signerWithANewKey(frodo), (upload) => storeContract(clientFor(frodo), upload, {}))
}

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
    expect(hex((await getZkDriveKey(contractsDrive))!.driveKey!), 'js-lib opens it with the key of the app').toBe(hex(server.driveKey))
  })

  it('locks the key of a file that is stored after the sign-in, and opens the file again when it is listed', async () => {
    const server = fakeIdentity()
    await signIn(server)

    await signAFile()

    expect(server.files.map((file) => file.keyHeader.type), 'the documents and the contract').toEqual([13, 13])
    expect((await listContracts(clientFor(frodo))).map((contract) => contract.files)).toEqual([
      [{ key: 'file0001', name: 'a.txt', size: 1, type: '' }],
    ])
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

    expect(refused).toBeInstanceOf(NoDriveKey)
    expect(server.asked).toEqual([])
  })
})
