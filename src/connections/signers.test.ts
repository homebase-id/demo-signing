import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeIdentity } from '../files/fakeIdentity'
import { askSigner, askWhoIsReady, listConnections, sendToOf, signerAnswerInWords } from './signers'

const sam = 'sam.dotyou.cloud'
const key = { publicKeyJwk: 'the key', isZeroKnowledge: true, callerMayWrite: true }

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('who can be picked', () => {
  it('is everybody the identity is connected to, by name, also when there are more than one answer holds', async () => {
    const server = fakeIdentity()
    const names = Array.from({ length: 250 }, (_, i) => `s${String(i).padStart(3, '0')}.example.com`)
    server.connections.push(...names.toReversed().map((odinId) => ({ odinId, inCircle: true })))

    expect(await listConnections(server.client)).toEqual(names)
    expect(server.asked.length, 'three answers of 100 at most').toBe(3)
  })

  it('is nobody without a connection', async () => {
    expect(await listConnections(fakeIdentity().client)).toEqual([])
  })
})

describe('somebody who is picked', () => {
  const asked = async (connection: object) => {
    const server = fakeIdentity()
    server.connections.push({ odinId: sam, inCircle: true, ...connection })
    return askSigner(server.client, sam)
  }

  it('is ready when they have the app and let this identity leave a file, and comes with the key of their drive', async () => {
    const answer = await asked({ drive: key })

    expect(answer).toEqual({ is: 'ready', publicKeyJwk: 'the key' })
    expect(signerAnswerInWords(answer)).toBe('ready')
  })

  it.each([
    ['does not have the app', {}],
    ['cannot be sent to', { drive: { ...key, callerMayWrite: false } }],
    ['cannot be sent to', { drive: { ...key, isZeroKnowledge: false } }],
    ['cannot be sent to', { refusal: { status: 403, title: 'Remote server returned 403' } }],
    ['could not be reached', { refusal: { status: 400, title: 'Failed while calling remote identity' } }],
    ['could not be reached', { refusal: { status: 500, title: 'Internal Server Error' } }],
  ])('%s: with %o', async (words, connection) => {
    expect(signerAnswerInWords(await asked(connection))).toBe(words)
  })

  it('is being asked before the answer comes', () => {
    expect(signerAnswerInWords(undefined)).toBe('asking…')
  })

  it('is no answer about them when the sign-in is over: that fails', async () => {
    await expect(asked({ refusal: { status: 401, title: 'Unauthorized' } })).rejects.toMatchObject({ response: { status: 401 } })
  })
})

describe('the keys a contract is sealed to', () => {
  it('are those of the drives of who is ready, of nobody else, and of none when nobody is picked', () => {
    const merrys = { odinId: 'merry.dotyou.cloud', answer: { is: 'ready' as const, publicKeyJwk: 'the key of merry' } }

    expect(sendToOf([{ odinId: sam, answer: { is: 'no app' } }, merrys, { odinId: 'pippin.dotyou.cloud' }])).toEqual({ 'merry.dotyou.cloud': 'the key of merry' })
    expect(sendToOf([])).toEqual({})
  })

  it('of a change are those of who can be sent to now; the others are left out', async () => {
    const server = fakeIdentity()
    server.connections.push(
      { odinId: sam, inCircle: true, drive: key },
      { odinId: 'merry.dotyou.cloud', inCircle: true },
      { odinId: 'pippin.dotyou.cloud', inCircle: true, refusal: { status: 500, title: 'Internal Server Error' } },
    )

    expect(await askWhoIsReady(server.client, [sam, 'merry.dotyou.cloud', 'pippin.dotyou.cloud'])).toEqual({ [sam]: 'the key' })
  })
})
