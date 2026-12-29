import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { forgetRefused } from '../auth/auth'
import { frodo } from '../auth/testSupport'
import { side } from '../contracts/testSupport'
import { enrolConnections } from './enrol'

const candidates = 'GET /api/v2/connections/circles/enrollment-candidates'
const addMany = 'POST /api/v2/connections/circles/add-many'

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('the connections from before the install', () => {
  it("are added to the app's circle, all in one request, and those in it are left as they are", async () => {
    const server = await side(frodo)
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

  it('are asked for, and nobody is added when all are in the circle', async () => {
    const server = await side(frodo)
    server.connections.push({ odinId: 'sam.dotyou.cloud', inCircle: true })

    await enrolConnections(frodo)

    expect(server.asked).toEqual([candidates])
  })

  it('are added once after a sign-in: whom the owner then takes out of the circle stays out when the page loads again', async () => {
    const server = await side(frodo)
    server.connections.push({ odinId: 'sam.dotyou.cloud', inCircle: false })
    await enrolConnections(frodo)
    server.connections[0].inCircle = false
    server.asked.length = 0

    await enrolConnections(frodo)

    expect(server.connections[0].inCircle).toBe(false)
    expect(server.asked).toEqual([])
  })

  it('are added again after a new sign-in, and what is kept of it goes with the sign-in', async () => {
    const server = await side(frodo)
    const before = [...server.kept.keys()]
    await enrolConnections(frodo)
    expect(server.kept.size).toBe(before.length + 1)

    await forgetRefused(frodo)

    expect(before).toEqual(expect.arrayContaining([...server.kept.keys()]))
  })

  it('are not added when the identity refuses: that is written to the console, and nothing fails', async () => {
    const server = await side(frodo)
    server.connections.push({ odinId: 'sam.dotyou.cloud', inCircle: false })
    server.refuseWith(403, 'The app may not read connections')

    await enrolConnections(frodo)

    expect(server.connections[0].inCircle).toBe(false)
    expect(console.error).toHaveBeenCalledTimes(1)
    server.asked.length = 0
    await enrolConnections(frodo)
    expect(server.asked, 'the next page load tries again').toEqual([candidates])
  })

  it('are not asked for with a sign-in that is not that of the identity on the screen', async () => {
    const server = await side(frodo)
    server.kept.set('identity', 'sam.dotyou.cloud')

    await enrolConnections(frodo)

    expect(server.asked).toEqual([])
    expect(console.error).toHaveBeenCalledTimes(1)
  })
})
