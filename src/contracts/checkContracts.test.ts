import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { changeContract, readList } from '../files/drive'
import { answersIn, contractsIn, identity, listContracts, merry, sam } from '../files/testSupport'
import { contractChecks, versionOf } from './checkContracts'
import { cancelContract, remindSigners } from './organizeContract'
import { signEnvelope } from '../envelope'
import { signerWithANewKey } from '../envelope/testSupport'
import type { OpenedContract } from './openContract'
import { standingOf } from './standing'
import { aContract, deliver, isChange, openedAt, sign, takeInAt, type Side } from './testSupport'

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
// As the page does it with each reading of the list
const readAt = async ({ here, client }: Side) => {
  here()
  return readList(client)
}
const checksOf = ({ name }: Side) => contractChecks(name, { checked: () => {}, rejected: () => {}, notRejected: () => {} }).checkAll
const checkAt = async (at: Side) => checksOf(at)(await readAt(at))
// Frodo changes it, and then takes it away: which of the two Sam's identity refuses
const refusedToFrodo = ({ frodo, sams }: Made) => {
  const [his] = contractsIn(frodo)
  sams.receive({ ...his, versionTag: 'another', content: 'another' })
  const change = contractsIn(sams)[0].content !== 'another'
  sams.takenBack(his)
  return { change, delete: contractsIn(sams).length === 1 }
}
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

    for (const at of all(made)) expect(await seenAt(at), at.name).toMatchObject({ waits: false, is: 'signed', signatures: 'theirs' })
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

    for (const at of all(made)) expect(await seenAt(at), at.name).toMatchObject({ is: 'signed', waits: false })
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

    for (const at of all(made)) expect(await seenAt(at), at.name).toMatchObject({ is: 'signed', waits: false })
  })

  it('is reminded with those who have not signed, also when they are the only one it waits for', async () => {
    const made = await aContract([identity, sam], false)
    await signedBy(made, sam)
    await newKey(made, sam)
    const { contract, known } = await seenAt(made.frodo)
    expect(known.signatures).toEqual({ [sam]: 'another key' })

    expect(await remindSigners(identity, contract, [sam])).toEqual({ to: [sam], notSentTo: [] })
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
