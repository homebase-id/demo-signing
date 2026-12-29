import { createExportedEccPair } from '@homebase-id/js-lib/auth'
import { uint8ArrayToBase64 } from '@homebase-id/js-lib/helpers'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { checkIntact, readSignedEnvelope, type Signer } from '../envelope'
import { signerWithANewKey } from '../envelope/testSupport'
import { contractReader, listAnswers, listContracts, storeContract } from '../files/drive'
import { failureInWords, NotSent } from '../files/refusal'
import { annex, identity, newContract, sam, signedInBrowser } from '../files/testSupport'
import { declineContract, signContract, stepsFor } from './answerContract'
import { openContract } from './openContract'
import { signAndSend } from './signAndSend'
import { takeAnswersIn } from './takeAnswersIn'

// Signing, declining and taking in between two identities that do what odin-core was read to do. The test carries what
// one sends to the other

type Side = Awaited<ReturnType<typeof signedInBrowser>> & { name: string; signer: Signer; drive: { publicKeyJwk: string } }

async function side(name: string): Promise<Side> {
  const keyPair = createExportedEccPair()
  const server = await signedInBrowser(name, keyPair)
  server.kept.set('identity', name)
  server.kept.set('BX0900', 'the token')
  server.kept.set('APSS', uint8ArrayToBase64(server.sharedSecret))
  return { ...server, name, signer: await signerWithANewKey(name), drive: { publicKeyJwk: (await keyPair).publicKeyJwk } }
}

const connect = (one: Side, other: Side) => {
  one.connections.push({ odinId: other.name, inCircle: true, drive: { ...other.drive, isZeroKnowledge: true, callerMayWrite: true } })
  one.signingKeys[other.name] = other.signer.publicKeyJwk
}

// Frodo organizes, Sam is asked; the contract has landed with Sam
async function aContract(signers = [identity, sam], organizerSigns = true) {
  const [frodo, sams] = [await side(identity), await side(sam)]
  connect(frodo, sams)
  connect(sams, frodo)
  frodo.here()
  const contract = newContract({ signers, files: [new File([annex], 'annex.txt', { type: 'text/plain' })] })
  await signAndSend(contract, identity, organizerSigns ? frodo.signer : undefined, (upload) =>
    storeContract(frodo.client, upload, { [sam]: sams.drive.publicKeyJwk }),
  )
  sams.receive(frodo.files[0])
  return { frodo, sams }
}

const openedAt = async ({ here, client, name }: Side) => {
  here()
  const [contract] = await listContracts(client)
  const opened = await openContract(contract, contractReader(client, contract), name)
  return { contract, opened }
}
const sign = async (at: Side) => {
  const { contract, opened } = await openedAt(at)
  return signContract(at.name, contract, opened.envelope!, at.signer)
}
const takeInAt = async ({ here, client, name }: Side) => {
  here()
  return takeAnswersIn(await listContracts(client), await listAnswers(client), name, stepsFor(name))
}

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
    const version = sams.files[0].versionTag

    expect(await sign(sams)).toEqual([])
    expect(sams.files[0].versionTag, 'the signer never changes the copy they were sent').toBe(version)
    frodo.receive(sams.files[1])
    const came = await takeInAt(frodo)

    expect([...came.values()]).toEqual([{ unusable: [], notSentTo: [] }])
    expect(await listAnswers(frodo.client), 'the answer is deleted').toEqual([])
    sams.receive(frodo.files[0])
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
    frodo.receive(sams.files[1])
    expect((await takeInAt(frodo)).size).toBe(0)
    expect(await listAnswers(frodo.client)).toMatchObject([{ from: sam, answer: 'declined', note: 'Not this year.' }])

    await sign(sams)
    frodo.receive(sams.files[2])
    await takeInAt(frodo)
    expect((await openedAt(frodo)).contract.signed).toEqual([identity, sam])
  })

  it('signs and sends nothing when a file is not what the envelope holds', async () => {
    const { sams } = await aContract()
    sams.files[0].payloads.get('file0001')![3] ^= 1

    await expect(sign(sams)).rejects.toThrow('The file annex.txt is not the one the contract names.')
    expect(sams.files.length).toBe(1)
  })

  it('reads no file and signs nothing when the organizer cannot be sent to', async () => {
    const { sams } = await aContract()
    const { contract, opened } = await openedAt(sams)
    delete sams.connections[0].drive
    sams.asked.length = 0

    const refused = await signContract(sam, contract, opened.envelope!, sams.signer).catch((e) => e)

    expect(refused).toBeInstanceOf(NotSent)
    expect(failureInWords('Not signed', sam, refused)).toBe('Not signed. frodo.dotyou.cloud does not have the app.')
    expect(sams.asked.some((asked) => asked.includes('/payload/'))).toBe(false)
  })

  it('is not sent to a signer who cannot be sent to: the organizer has the signature all the same', async () => {
    const { frodo, sams } = await aContract()
    await sign(sams)
    frodo.receive(sams.files[1])
    delete frodo.connections[0].drive

    expect([...(await takeInAt(frodo)).values()]).toEqual([{ unusable: [], notSentTo: [sam] }])
    expect((await openedAt(frodo)).contract.signed).toEqual([identity, sam])
  })
})

describe('the signature of an organizer who did not sign when sending', () => {
  it('goes straight into the contract, and to the others', async () => {
    const { frodo, sams } = await aContract([identity, sam], false)

    expect(await sign(frodo)).toEqual([])

    expect(frodo.files.length, 'no answer is made').toBe(1)
    sams.receive(frodo.files[0])
    const { contract, opened } = await openedAt(sams)
    expect(contract.signed).toEqual([identity])
    expect(opened.envelope).toEqual(await readSignedEnvelope(await contractReader(sams.client, contract).envelope()))
  })
})
