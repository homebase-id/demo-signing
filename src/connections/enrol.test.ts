import { uint8ArrayToBase64 } from '@homebase-id/js-lib/helpers'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { frodo, stubLocalStorage } from '../auth/testSupport'
import { fakeIdentity } from '../files/fakeIdentity'
import { enrolConnections } from './enrol'

const candidates = 'GET /api/v2/connections/circles/enrollment-candidates'
const addMany = 'POST /api/v2/connections/circles/add-many'

function signedIn() {
  const server = fakeIdentity()
  const kept = stubLocalStorage()
  kept.set('identity', frodo)
  kept.set('BX0900', 'the token')
  kept.set('APSS', uint8ArrayToBase64(server.sharedSecret))
  return { ...server, kept }
}

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('the connections from before the install', () => {
  it("are added to the app's circle, all in one request, and those in it are left as they are", async () => {
    const server = signedIn()
    server.connections.push(
      { odinId: 'sam.dotyou.cloud', inCircle: false },
      { odinId: 'merry.dotyou.cloud', inCircle: true },
      { odinId: 'pippin.dotyou.cloud', inCircle: false },
    )

    await enrolConnections(frodo)

    expect(server.connections.filter((one) => !one.inCircle)).toEqual([])
    expect(server.asked).toEqual([candidates, addMany])
    expect(console.error).not.toHaveBeenCalled()
  })

  it('are asked for each time, and nobody is added when all are in the circle', async () => {
    const server = signedIn()
    server.connections.push({ odinId: 'sam.dotyou.cloud', inCircle: true })

    await enrolConnections(frodo)
    await enrolConnections(frodo)

    expect(server.asked).toEqual([candidates, candidates])
  })

  it('are not added when the identity refuses: that is written to the console, and nothing fails', async () => {
    const server = signedIn()
    server.connections.push({ odinId: 'sam.dotyou.cloud', inCircle: false })
    server.refuseWith(403, 'The app may not read connections')

    await enrolConnections(frodo)

    expect(server.connections[0].inCircle).toBe(false)
    expect(console.error).toHaveBeenCalledTimes(1)
  })

  it('are not asked for with a sign-in that is not that of the identity on the screen', async () => {
    const server = signedIn()
    server.kept.set('identity', 'sam.dotyou.cloud')

    await enrolConnections(frodo)

    expect(server.asked).toEqual([])
    expect(console.error).toHaveBeenCalledTimes(1)
  })
})
