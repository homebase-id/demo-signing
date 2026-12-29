import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { checkIntact, readSignedEnvelope } from '../envelope'
import { contractReader } from '../files/drive'
import { failureInWords, NotDone } from '../files/refusal'
import { answersIn, contractsIn, documentsIn, identity, listAnswers, sam } from '../files/testSupport'
import { declineContract, signContract } from './answerContract'
import { aContract, openedAt, sign, takeInAt } from './testSupport'

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('a contract that is signed by somebody who was asked', () => {
  it('goes to the organizer as an answer, into the contract, and back to the signer, who then has all signatures', async () => {
    const { frodo, sams } = await aContract()
    const version = contractsIn(sams)[0].versionTag

    await sign(sams)
    expect(contractsIn(sams)[0].versionTag, 'the signer never changes the copy they were sent').toBe(version)
    frodo.receive(answersIn(sams)[0])
    const came = await takeInAt(frodo)

    expect([...came.values()]).toEqual([{ unusable: [], sent: { to: [sam], notSentTo: [] } }])
    expect(await listAnswers(frodo.client), 'the answer is deleted').toEqual([])
    sams.receive(contractsIn(frodo)[0])
    for (const at of [frodo, sams]) {
      const { contract, opened } = await openedAt(at)
      expect(contract.signed, at.name).toEqual([identity, sam])
      expect(opened.notTrusted, at.name).toBeUndefined()
      expect(opened.signers.every((signer) => signer.signedAt), at.name).toBe(true)
      expect(await checkIntact(opened.envelope!), at.name).toEqual({ intact: true, complete: true })
    }
    sams.here()
    expect(await listAnswers(sams.client), 'the signer keeps theirs').toMatchObject([{ from: sam, answer: 'signed' }])
  })

  it('can have been declined before', async () => {
    const { frodo, sams } = await aContract()
    const { contract } = await openedAt(sams)

    await declineContract(sam, contract, ' Not this year. ')
    frodo.receive(answersIn(sams)[0])
    expect((await takeInAt(frodo)).size).toBe(0)
    expect(await listAnswers(frodo.client)).toMatchObject([{ from: sam, answer: 'declined', note: 'Not this year.' }])

    await sign(sams)
    frodo.receive(answersIn(sams)[1])
    await takeInAt(frodo)
    expect((await openedAt(frodo)).contract.signed).toEqual([identity, sam])
  })

  it('signs and sends nothing when a file is not what the envelope holds', async () => {
    const { sams } = await aContract()
    documentsIn(sams)[0].payloads.get('file0001')![3] ^= 1

    await expect(sign(sams)).rejects.toThrow('The file annex.txt is not the one the contract names.')
    expect(answersIn(sams)).toEqual([])
  })

  it('reads no file and signs nothing when the organizer cannot be sent to', async () => {
    const { sams } = await aContract()
    const { contract, opened } = await openedAt(sams)
    delete sams.connections[0].drive
    sams.asked.length = 0

    const refused = await signContract(sam, contract, { ...opened, envelope: opened.envelope! }, sams.signer).catch((e) => e)

    expect(refused).toBeInstanceOf(NotDone)
    expect(failureInWords('Not signed', sam, refused)).toBe('Not signed. frodo.dotyou.cloud does not have the app.')
    expect(sams.asked.some((asked) => asked.includes('/payload/'))).toBe(false)
  })

  it('is not sent to a signer who cannot be sent to: the organizer has the signature all the same', async () => {
    const { frodo, sams } = await aContract()
    await sign(sams)
    frodo.receive(answersIn(sams)[0])
    delete frodo.connections[0].drive

    expect([...(await takeInAt(frodo)).values()]).toEqual([{ unusable: [], sent: { to: [sam], notSentTo: [sam] } }])
    expect((await openedAt(frodo)).contract.signed).toEqual([identity, sam])
  })
})

describe('the signature of an organizer who did not sign when sending', () => {
  it('goes straight into the contract, and to the others', async () => {
    const { frodo, sams } = await aContract([identity, sam], false)

    expect(await sign(frodo)).toEqual({ to: [sam], notSentTo: [] })

    expect(answersIn(frodo), 'no answer is made').toEqual([])
    sams.receive(contractsIn(frodo)[0])
    const { contract, opened } = await openedAt(sams)
    expect(contract.signed).toEqual([identity])
    expect(opened.envelope).toEqual(await readSignedEnvelope(await contractReader(sams.client, contract).envelope()))
  })
})
