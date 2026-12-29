import { createExportedEccPair, getPublicSigningKey } from '@homebase-id/js-lib/auth'
import { uint8ArrayToBase64 } from '@homebase-id/js-lib/helpers'
import { vi } from 'vitest'
import type { Signer } from '../envelope'
import { signerWithANewKey } from '../envelope/testSupport'
import { signedBy } from '../files/answerFile'
import { contractReader, findDocuments, readList } from '../files/drive'
import { annex, contractsIn, documentsIn, identity, newContract, sam, signedInBrowser } from '../files/testSupport'
import { signContract } from './answerContract'
import { askWhoSigned, openContract, withDocuments } from './openContract'
import { closeContract, readContracts, sendContract, signOwnContract, type Sent, type ToSend } from './organizeContract'
import type { NewContract } from './signAndSend'
import type { TakenIn } from './takeAnswersIn'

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
  // Everybody can ask anybody for the key they publish
  const all = [frodo, ...Object.values(asked)]
  for (const one of all) for (const { name, signer } of all) one.signingKeys[name] = signer.publicKeyJwk
  await sendFrom(frodo, asked, { signers }, organizerSigns)
  return { frodo, asked, sams: asked[sam] }
}

// A new contract of Frodo's, which lands with the others
export async function sendFrom(
  frodo: Side,
  asked: Record<string, Side>,
  change: Partial<NewContract> = {},
  organizerSigns = true,
  replacing?: ToSend['replacing'],
): Promise<Sent> {
  frodo.here()
  const contract = newContract({ files: [new File([annex], 'annex.txt', { type: 'text/plain' })], ...change })
  const sendTo = Object.fromEntries(Object.values(asked).map(({ name, drive }) => [name, drive.publicKeyJwk]))
  const sent = await sendContract(identity, { contract, signer: organizerSigns ? frodo.signer : undefined, sendTo, replacing })
  deliver(documentsIn(frodo).at(-1)!, asked)
  deliver(contractsIn(frodo).at(-1)!, asked)
  return sent
}

// A file as it went out last lands with those it was sent to, and only with them
export function deliver(file: Side['files'][number], asked: Record<string, Side>) {
  for (const recipient of file.transitOptions?.recipients ?? [])
    if (file.transitOptions!.recipientKeyHeaders[recipient]) asked[recipient].receive(file)
}

// The connection drops while Sam, or whoever it is, is asked for something: that is done or not, no answer comes, and nothing else
// is answered until their browser is there again (here)
export function droppingAt({ here, fetch }: Side, isIt: (asked: string) => boolean, isDone: boolean) {
  here()
  let isDown = false
  vi.stubGlobal('fetch', async (...given: Parameters<typeof fetch>) => {
    const request = new Request(...given)
    if (!isDown && isIt(`${request.method} ${new URL(request.url).pathname}`)) {
      isDown = true
      if (isDone) await fetch(request)
    }
    if (isDown) throw new TypeError('fetch failed')
    return fetch(request)
  })
}
export const isUpload = (asked: string) => /^POST .*\/files$/.test(asked)
export const isChange = (asked: string) => asked.startsWith('PATCH')

// As the page has it once everybody who signed has answered
export const openedAt = async ({ here, client, name }: Side) => {
  here()
  const { contracts: [contract], answers } = await readList(client)
  const came = await openContract(contract, contractReader(client, contract), name, signedBy(name, contract, answers))
  let opened = withDocuments(came, await findDocuments(client, contract))
  await askWhoSigned(opened, getPublicSigningKey, (now) => (opened = now))
  return { contract, opened }
}
// As the page does it: the organizer's own goes straight into the contract
export const sign = async (at: Side) => {
  const { contract, opened } = await openedAt(at)
  return (contract.from === at.name ? signOwnContract : signContract)(at.name, contract, opened, at.signer)
}
export const closeAt = async (at: Side) => {
  const { contract, opened } = await openedAt(at)
  return closeContract(at.name, contract, opened, at.signer)
}
export const takeInAt = async ({ here, name }: Side) => {
  here()
  let came = new Map<string, TakenIn>()
  await readContracts(name, { begin: () => true, listed: () => {}, takenIn: (now) => (came = now) })
  return came
}
