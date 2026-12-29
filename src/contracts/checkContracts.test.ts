import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { changeContract, contractReader, noteConfirmed, readList } from '../files/drive'
import { answersIn, contractsIn, identity, listContracts, merry, sam } from '../files/testSupport'
import { contractChecks, versionOf } from './checkContracts'
import { cancelContract, remindSigners } from './organizeContract'
import { signEnvelope } from '../envelope'
import { signerWithANewKey } from '../envelope/testSupport'
import { openContract, type OpenedContract } from './openContract'
import { standingOf, type Standing } from './standing'
import { effectInWords } from './whereItStands'
import { aContract, closeAt, deliver, isChange, openedAt, sign, takeInAt, type Side } from './testSupport'

// What is found out behind the list. What is rejected is in rejectContract.test.ts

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
const closedByFrodo = async () => {
  const made = await aContract([identity, sam, merry])
  await signedBy(made, sam, merry)
  await closeAt(made.frodo)
  deliver(contractsIn(made.frodo)[0], made.asked)
  return made
}
// As the page does it with each reading of the list
const readAt = async ({ here, client }: Side) => {
  here()
  return readList(client)
}
const checksOf = ({ name }: Side) => contractChecks(name, { checked: () => {}, rejected: () => {}, notRejected: () => {} }).checkAll
const checkAt = async (at: Side) => checksOf(at)(await readAt(at))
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

describe('a contract that is closed', () => {
  it('becomes the own one of who signed it, as it is, and once: its organizer can change or remove it no more', async () => {
    const made = await closedByFrodo()
    const { sams } = made
    const [before] = await listContracts((sams.here(), sams.client))
    const { payloads } = structuredClone(contractsIn(sams)[0])
    sams.asked.length = 0

    await checkAt(sams)
    await checkAt(sams)

    expect(sams.asked.filter(isChange), 'the contract, and in his answer that every key was confirmed').toHaveLength(2)
    expect(contractsIn(sams)[0]).toMatchObject({ from: identity, sentPayloads: [], payloads, transitOptions: { recipients: [] } })
    const { contract, opened } = await openedAt(sams)
    expect(contract).toEqual({ ...before, versionTag: expect.any(String), header: expect.anything() })
    expect(contract.versionTag).not.toBe(before.versionTag)
    expect(opened.known).toMatchObject({ organizerDid: undefined, closed: { is: 'theirs' }, signatures: { [identity]: 'theirs', [sam]: 'theirs', [merry]: 'theirs' } })
    expect(refusedToFrodo(made)).toEqual(both)
  })

  it('is left as it is when it is sent again', async () => {
    const made = await closedByFrodo()
    await checkAt(made.sams)
    const before = structuredClone(contractsIn(made.sams)[0])

    expect(made.sams.receive(contractsIn(made.frodo)[0])).toBe(false)

    expect(contractsIn(made.sams)).toEqual([before])
  })

  it.each([identity, merry])('becomes theirs at once when somebody cannot be asked for their key, and is known to be in effect with a later reading that can: %s', async (away) => {
    const made = await closedByFrodo()
    const list = await readAt(made.sams)
    const seen: Standing[] = []
    const { checkAll } = contractChecks(sam, { checked: (_, { known }) => seen.push(standingOf(known, sam, list.answers)), rejected: () => expect.unreachable(), notRejected: () => expect.unreachable() })
    made.sams.asked.length = 0
    failing(made, ({ url }) => new URL(url).hostname === away)

    await checkAll(list)

    expect(made.sams.asked.filter(isChange)).toHaveLength(1)
    expect(refusedToFrodo(made)).toEqual(both)
    expect((await readAt(made.sams)).answers[0].confirmed).toBeUndefined()
    expect(seen.at(-1)).toMatchObject({ is: 'waiting for others' })
    expect(effectInWords(identity, sam, seen.at(-1)!)).toBe(`Not known to be in effect: ${away} could not be asked for their key`)
    await checkAll(await readAt(made.sams))
    expect(seen.at(-1)).toMatchObject({ is: 'in effect' })
    expect((await openedAt(made.sams)).opened.known.closed?.is, 'after the page is loaded again too').toBe('theirs')
  })

  it('is not in effect by the word of its organizer that everybody was confirmed, or by what was confirmed of another closing', async () => {
    const made = await closedByFrodo()
    const [answer] = (await readAt(made.sams)).answers
    await noteConfirmed(made.sams.client, answer, 'the signature of another closure')

    const { contracts, answers } = await readAt(made.sams)

    expect(answers[0]).toMatchObject({ ...answer, confirmed: 'the signature of another closure' })
    const opened = await openContract(contracts[0], contractReader(made.sams.client, contracts[0]), sam, answers)
    expect(opened.known.closed?.is).toBe('checking')
  })

  it('stays as it came when that fails, and becomes theirs with the next reading', async () => {
    const made = await closedByFrodo()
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
    const made = await closedByFrodo()
    const list = await readAt(made.sams)
    const { contract } = await openedAt(made.frodo)
    await changeContract(made.frodo.client, contract, {}, { recipients: [sam], sendTo: { [sam]: made.sams.drive.publicKeyJwk } })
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
  it.each(['waits', 'is cancelled', 'waits to be closed'])('stays with its organizer when it %s, so that their next change of it arrives', async (state) => {
    const made = await aContract([identity, sam, merry])
    await signedBy(made, sam)
    if (state === 'waits to be closed') await signedBy(made, merry)
    if (state === 'is cancelled') {
      await cancelContract(identity, (await openedAt(made.frodo)).contract, '')
      deliver(contractsIn(made.frodo)[0], made.asked)
    }
    made.sams.asked.length = 0

    await checkAt(made.sams)

    expect(made.sams.asked.filter(isChange)).toEqual([])
    expect(refusedToFrodo(made)).toEqual({ change: false, delete: false })
  })
})

describe('a signer who gets a new signing key', () => {
  const newKey = async ({ frodo, asked }: Made, who: string) => {
    const signer = await signerWithANewKey(who)
    const at = [frodo, ...Object.values(asked)]
    for (const one of at) one.signingKeys[who] = signer.publicKeyJwk
    at.find((one) => one.name === who)!.signer = signer // signed out and in again
  }
  // As the list and the page have it, after a reading
  const seenAt = async (at: Side) => {
    const seen = new Map<string, OpenedContract>()
    const listed = await readAt(at)
    await contractChecks(at.name, { checked: (version, opened) => seen.set(version, opened), rejected: () => expect.unreachable(), notRejected: () => expect.unreachable() }).checkAll(listed)
    const { contracts: [contract], answers } = listed
    const { known } = seen.get(versionOf(contract, at.name, answers)) ?? (await openedAt(at)).opened
    return { known, contract, ...standingOf(known, at.name, answers) }
  }
  const all = ({ frodo, asked }: Made) => [frodo, ...Object.values(asked)]
  const signAgain = async (made: Made, who: string) => {
    await sign(made.asked[who])
    made.frodo.receive(answersIn(made.asked[who]).at(-1)!)
    await takeInAt(made.frodo)
    deliver(contractsIn(made.frodo)[0], made.asked)
  }

  it('between signing and the last signature signs again: until then nobody has it complete, and nothing is rejected', async () => {
    const made = await aContract([identity, sam, merry])
    await signedBy(made, sam)
    await newKey(made, sam)
    await signedBy(made, merry)

    for (const at of all(made)) expect(await seenAt(at), at.name).toMatchObject({ waits: true, is: at.name === sam ? 'waiting for you' : 'waiting for others', signAgain: at.name === sam })

    await signAgain(made, sam)

    for (const at of all(made)) expect(await seenAt(at), at.name).toMatchObject({ waits: false, is: at.name === identity ? 'waiting for you' : 'waiting for others', signatures: 'theirs' })
    expect((await openedAt(made.sams)).opened.envelope!.Signatures).toHaveLength(3)
  })

  it('does so too when it is the organizer', async () => {
    const made = await aContract()
    await newKey(made, identity)
    await signedBy(made, sam)

    expect(await seenAt(made.frodo)).toMatchObject({ is: 'waiting for you', signAgain: true })
    expect(await seenAt(made.sams)).toMatchObject({ is: 'waiting for others', youSigned: true })
    await sign(made.frodo)
    deliver(contractsIn(made.frodo)[0], made.asked)

    for (const at of all(made)) expect(await seenAt(at), at.name).toMatchObject({ may: { close: at.name === identity }, waits: false })
    // Sam keeps what he signed, and nobody says that it was changed
    expect((await openedAt(made.sams)).opened.known.organizerDid).toBeUndefined()
  })

  it('does so when two do, one after the other', async () => {
    const made = await aContract([identity, sam, merry])
    await signedBy(made, sam)
    await newKey(made, sam)
    await newKey(made, identity)
    await signedBy(made, merry)
    expect(await seenAt(made.asked[merry])).toMatchObject({ is: 'waiting for others', known: { signed: [merry] } })

    await signAgain(made, sam)
    expect(await seenAt(made.asked[merry])).toMatchObject({ waits: true, known: { signed: [sam, merry] } })
    await sign(made.frodo)
    deliver(contractsIn(made.frodo)[0], made.asked)

    for (const at of all(made)) expect(await seenAt(at), at.name).toMatchObject({ may: { close: at.name === identity }, waits: false })
  })

  it('after it was closed changes nothing about it: nobody is asked for a key again, whoever has another one', async () => {
    const made = await closedByFrodo()
    for (const at of Object.values(made.asked)) at.asked.length = 0
    for (const at of Object.values(made.asked)) await checkAt(at)
    const askedForAKey = (at: Side) => at.asked.filter((asked) => asked.endsWith('/public/keys/signing'))
    for (const at of Object.values(made.asked)) expect(askedForAKey(at), 'each of the three, once').toHaveLength(3)
    for (const who of [identity, sam, merry]) await newKey(made, who)
    for (const at of all(made)) at.asked.length = 0

    for (const at of all(made)) {
      expect(await seenAt(at), at.name).toMatchObject({ is: 'in effect', signAgain: false, signatures: 'theirs' })
      expect(askedForAKey(at), at.name).toEqual([])
    }
  })

  it.each([identity, sam, merry])('between the closing and the first look of a reader leaves whether it is in effect open: %s. Nothing is removed, and it is asked again', async (who) => {
    const made = await closedByFrodo()
    const oldKey = made.sams.signingKeys[who]
    await newKey(made, who)

    for (let reading = 0; reading < 2; reading++) {
      const seen = await seenAt(made.sams)
      expect(seen).toMatchObject({ is: 'waiting for others', may: { withdraw: false }, known: { signatures: { [who]: 'another key' } } })
      const what = who === identity ? `the closing by ${who}` : `the signature of ${who}`
      expect(effectInWords(identity, sam, seen)).toBe(`Not known to be in effect: ${what} is with a key they do not publish now`)
      expect(contractsIn(made.sams)).toHaveLength(1)
    }
    expect(refusedToFrodo(made)).toEqual(both)
    made.sams.signingKeys[who] = oldKey
    expect(await seenAt(made.sams)).toMatchObject({ is: 'in effect' })
  })

  it('is reminded with those who have not signed, also when they are the only one it waits for', async () => {
    const made = await aContract([identity, sam], false)
    await signedBy(made, sam)
    await newKey(made, sam)
    const { contract, known } = await seenAt(made.frodo)
    expect(known.signatures).toEqual({ [sam]: 'another key' })

    await remindSigners(identity, contract, [sam])

    expect(contractsIn(made.frodo)[0].transitOptions).toMatchObject({ recipients: [sam], useAppNotification: true })
  })
})

describe('a signature that somebody made up in the name of another', () => {
  it('counts for nothing: the contract stays open, with them to sign it, and is not rejected', async () => {
    const made = await aContract([identity, sam, merry])
    const { contract, opened } = await openedAt(made.frodo)
    const envelope = await signEnvelope(opened.envelope!, await signerWithANewKey(merry))
    const sendTo = Object.fromEntries(Object.values(made.asked).map((at) => [at.name, at.drive.publicKeyJwk]))
    await changeContract(made.frodo.client, contract, { envelope }, { recipients: [sam, merry], sendTo })
    deliver(contractsIn(made.frodo)[0], made.asked)

    for (const at of [made.sams, made.asked[merry]]) {
      await checkAt(at)
      expect([contractsIn(at).length, answersIn(at).length]).toEqual([1, 0])
    }
    await signedBy(made, merry, sam)
    made.sams.here()
    expect((await listContracts(made.sams.client))[0].signed.toSorted()).toEqual([identity, merry, sam])
  })
})
