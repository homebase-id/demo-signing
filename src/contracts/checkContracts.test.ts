import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readList } from '../files/drive'
import { answersIn, contractsIn, identity, listContracts, merry, sam } from '../files/testSupport'
import { contractChecks } from './checkContracts'
import { cancelContract, sendAgain } from './organizeContract'
import { aContract, deliver, openedAt, sign, takeInAt, type Side } from './testSupport'

// When the contract file becomes the own one of somebody who signed it. What is rejected is in rejectContract.test.ts

type Made = Awaited<ReturnType<typeof aContract>>

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

// Each signs in turn, and Frodo's app takes it in
async function signedBy({ frodo, asked }: Made, ...who: string[]) {
  for (const name of who) {
    await sign(asked[name])
    frodo.receive(answersIn(asked[name])[0])
    await takeInAt(frodo)
    deliver(contractsIn(frodo)[0], asked)
  }
}
const signedByAll = async () => {
  const made = await aContract([identity, sam, merry])
  await signedBy(made, sam, merry)
  return made
}
// As the page does it with each reading of the list
const readAt = async ({ here, client }: Side) => {
  here()
  return readList(client)
}
const checksOf = ({ name }: Side) => contractChecks(name, { checked: () => {}, rejected: () => {}, notRejected: () => {} }).checkAll
const checkAt = async (at: Side) => checksOf(at)(await readAt(at))
const isChange = (asked: string) => asked.startsWith('PATCH')
// A request of Sam's that matches fails
const failing = ({ sams }: Made, matches: (request: Request) => boolean) =>
  vi.stubGlobal('fetch', (...given: Parameters<typeof sams.fetch>) => {
    const request = new Request(...given)
    return matches(request) ? Promise.reject(new TypeError('fetch failed')) : sams.fetch(request)
  })

// Frodo changes it, and then takes it away: which of the two Sam's identity refuses
const refusedToFrodo = ({ frodo, sams }: Made) => {
  const [his] = contractsIn(frodo)
  sams.receive({ ...his, versionTag: 'another', content: 'another' })
  const change = contractsIn(sams)[0].content !== 'another'
  sams.takenBack(his)
  return { change, delete: contractsIn(sams).length === 1 }
}
const both = { change: true, delete: true }

describe('a contract that everybody has signed', () => {
  it('becomes the own one of who signed it, as it is, and once: its organizer can change or remove it no more', async () => {
    const made = await signedByAll()
    const { sams } = made
    const [before] = await listContracts((sams.here(), sams.client))
    const { payloads } = structuredClone(contractsIn(sams)[0])
    sams.asked.length = 0

    await checkAt(sams)
    await checkAt(sams)

    expect(sams.asked.filter(isChange)).toHaveLength(1)
    expect(contractsIn(sams)[0]).toMatchObject({ from: identity, sentPayloads: [], payloads, transitOptions: { recipients: [] } })
    const { contract, opened } = await openedAt(sams)
    expect(contract).toEqual({ ...before, versionTag: expect.any(String), header: expect.anything() })
    expect(contract.versionTag).not.toBe(before.versionTag)
    expect(opened.known).toMatchObject({ organizerDid: undefined, signatures: { [identity]: 'theirs', [sam]: 'theirs', [merry]: 'theirs' } })
    expect(refusedToFrodo(made)).toEqual(both)
  })

  it('is left as it is when it is sent again, and its organizer is told nothing of a failure', async () => {
    const made = await signedByAll()
    await checkAt(made.sams)
    const before = structuredClone(contractsIn(made.sams)[0])

    const { contract } = await openedAt(made.frodo)
    expect(await sendAgain(identity, contract)).toEqual({ to: [sam, merry], notSentTo: [] })
    deliver(contractsIn(made.frodo)[0], made.asked)

    expect(contractsIn(made.sams)).toEqual([before])
  })

  it('stays with its organizer while a signature could not be checked, until a later reading that can', async () => {
    const made = await signedByAll()
    const list = await readAt(made.sams)
    const checkAll = checksOf(made.sams)
    made.sams.asked.length = 0
    failing(made, ({ url }) => new URL(url).hostname === merry)

    await checkAll(list)

    expect(made.sams.asked.filter(isChange)).toEqual([])
    await checkAll(await readAt(made.sams))
    expect(refusedToFrodo(made)).toEqual(both)
  })

  it('stays as it came when that fails, and becomes theirs with the next reading', async () => {
    const made = await signedByAll()
    const checkAll = checksOf(made.sams)
    const list = await readAt(made.sams)
    const before = structuredClone(contractsIn(made.sams)[0])
    failing(made, ({ method }) => method === 'PATCH')

    await checkAll(list)

    expect(contractsIn(made.sams)).toEqual([before])
    await checkAll(await readAt(made.sams))
    expect(refusedToFrodo(made)).toEqual(both)
  })

  it('is not written over when it is another version by then: that one is checked, and theirs with the next reading', async () => {
    const made = await signedByAll()
    const list = await readAt(made.sams)
    const { contract } = await openedAt(made.frodo)
    await sendAgain(identity, contract)
    deliver(contractsIn(made.frodo)[0], made.asked)
    const later = structuredClone(contractsIn(made.sams)[0])
    made.sams.here()

    await checksOf(made.sams)(list)

    expect(contractsIn(made.sams)).toEqual([later])
    await checkAt(made.sams)
    expect(refusedToFrodo(made)).toEqual(both)
  })
})

describe('a contract that still waits for somebody', () => {
  it.each(['waits', 'is cancelled'])('stays with its organizer when it %s, so that their next change of it arrives', async (state) => {
    const made = await aContract([identity, sam, merry])
    await signedBy(made, sam)
    if (state === 'is cancelled') {
      await cancelContract(identity, (await openedAt(made.frodo)).contract, '')
      deliver(contractsIn(made.frodo)[0], made.asked)
    }
    made.sams.asked.length = 0

    await checkAt(made.sams)

    expect(made.sams.asked.filter(isChange)).toEqual([])
    expect(refusedToFrodo(made)).toEqual({ change: false, delete: false })
  })

  it('is none of the organizer’s own, however many signed it', async () => {
    const { frodo } = await signedByAll()
    frodo.asked.length = 0

    await checkAt(frodo)

    expect(frodo.asked.filter(isChange)).toEqual([])
  })
})
