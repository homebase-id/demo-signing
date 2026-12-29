import { createExportedEccPair } from '@homebase-id/js-lib/auth'
import { uint8ArrayToBase64 } from '@homebase-id/js-lib/helpers'
import type { Signer } from '../envelope'
import { signerWithANewKey } from '../envelope/testSupport'
import { contractReader, findDocuments, listAnswers, listContracts, storeContract } from '../files/drive'
import { annex, contractsIn, documentsIn, identity, newContract, sam, signedInBrowser } from '../files/testSupport'
import { signContract, stepsFor } from './answerContract'
import { openContract } from './openContract'
import type { Sent } from './organizeContract'
import { signAndSend, type NewContract } from './signAndSend'
import { takeAnswersIn } from './takeAnswersIn'

// Signing, declining and taking in between identities that do what odin-core was read to do. The test carries what
// one sends to the other

export type Side = Awaited<ReturnType<typeof signedInBrowser>> & { name: string; signer: Signer; drive: { publicKeyJwk: string } }

export async function side(name: string): Promise<Side> {
  const keyPair = createExportedEccPair()
  const server = await signedInBrowser(name, keyPair)
  server.kept.set('identity', name)
  server.kept.set('BX0900', 'the token')
  server.kept.set('APSS', uint8ArrayToBase64(server.sharedSecret))
  return { ...server, name, signer: await signerWithANewKey(name), drive: { publicKeyJwk: (await keyPair).publicKeyJwk } }
}

export const connect = (one: Side, other: Side) => {
  one.connections.push({ odinId: other.name, inCircle: true, drive: { ...other.drive, isZeroKnowledge: true, callerMayWrite: true } })
  one.signingKeys[other.name] = other.signer.publicKeyJwk
}

// Frodo organizes, the others on it are asked; the contract has landed with each of them
export async function aContract(signers = [identity, sam], organizerSigns = true) {
  const frodo = await side(identity)
  const asked: Record<string, Side> = {}
  for (const name of signers.filter((signer) => signer !== identity)) {
    asked[name] = await side(name)
    connect(frodo, asked[name])
    connect(asked[name], frodo)
  }
  await sendFrom(frodo, asked, { signers }, organizerSigns)
  return { frodo, asked, sams: asked[sam] }
}

// A new contract of Frodo's, as the page sends it
export async function sendFrom(frodo: Side, asked: Record<string, Side>, change: Partial<NewContract> = {}, organizerSigns = true): Promise<Sent> {
  frodo.here()
  const contract = newContract({ files: [new File([annex], 'annex.txt', { type: 'text/plain' })], ...change })
  const sendTo = Object.fromEntries(Object.values(asked).map(({ name, drive }) => [name, drive.publicKeyJwk]))
  const notSentTo = await signAndSend(contract, identity, organizerSigns ? frodo.signer : undefined, (upload) => storeContract(frodo.client, upload, sendTo))
  deliver(documentsIn(frodo).at(-1)!, asked)
  deliver(contractsIn(frodo).at(-1)!, asked)
  return { title: contract.title, to: Object.keys(sendTo), notSentTo }
}

// A file as it went out last lands with those it was sent to, and only with them
export function deliver(file: Side['files'][number], asked: Record<string, Side>) {
  for (const recipient of file.transitOptions?.recipients ?? [])
    if (file.transitOptions!.recipientKeyHeaders[recipient]) asked[recipient].receive(file)
}

export const openedAt = async ({ here, client, name }: Side) => {
  here()
  const [contract] = await listContracts(client)
  const documents = await findDocuments(client, contract)
  const opened = await openContract(contract, documents, contractReader(client, contract, documents), name)
  return { contract, opened }
}
export const sign = async (at: Side) => {
  const { contract, opened } = await openedAt(at)
  return signContract(at.name, contract, { ...opened, envelope: opened.envelope! }, at.signer)
}
export const takeInAt = async ({ here, client, name }: Side) => {
  here()
  return takeAnswersIn(await listContracts(client), await listAnswers(client), name, stepsFor(name))
}
