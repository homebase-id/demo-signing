import { getDrivePublicKey, type DotYouClient } from '@homebase-id/js-lib/core'
import { getConnections } from '@homebase-id/js-lib/network'
import { appDefinition, contractsDrive } from '../appDefinition'
import type { SendTo } from '../files/drive'

const pageLength = 100

// Everybody the identity is connected to, by name
export async function listConnections(client: DotYouClient): Promise<string[]> {
  const names: string[] = []
  let cursor: unknown
  do {
    const page = await getConnections(client, { count: pageLength, cursor })
    names.push(...page.results.map((connection) => connection.odinId))
    cursor = page.cursor
  } while (cursor)
  return names.sort()
}

// Whether somebody can be on a contract. Only who is ready can: with the key of their drive the contract is sealed to them
export type SignerAnswer =
  | { is: 'ready'; publicKeyJwk: string }
  | { is: 'no app' }
  | { is: 'not to be sent to' } // the app is there, and does not let this identity leave a file
  | { is: 'not reached' }

// Fails only when the sign-in is over (401)
export async function askSigner(client: DotYouClient, odinId: string): Promise<SignerAnswer> {
  try {
    const drive = await getDrivePublicKey(client, odinId, appDefinition.slug, contractsDrive.driveSlug!)
    return drive.isZeroKnowledge && drive.callerMayWrite ? { is: 'ready', publicKeyJwk: drive.publicKeyJwk } : { is: 'not to be sent to' }
  } catch (e) {
    const { status, data } = (e as { response?: { status?: number; data?: { errorCode?: string } } }).response ?? {}
    if (status === 401) throw e
    if (data?.errorCode === 'invalidDrive') return { is: 'no app' }
    console.error(`Asking for the drive of ${odinId}:`, e)
    return { is: status === 403 ? 'not to be sent to' : 'not reached' }
  }
}

// Somebody who is to be on a contract
export interface Picked {
  odinId: string
  answer?: SignerAnswer // none while they are asked
}

// Those who are ready, each with the key of their drive
export const sendToOf = (picked: Picked[]): SendTo =>
  Object.fromEntries(picked.flatMap(({ odinId, answer }) => (answer?.is === 'ready' ? [[odinId, answer.publicKeyJwk]] : [])))

// The same, asked now. Fails only when the sign-in is over
export const askWhoIsReady = async (client: DotYouClient, odinIds: string[]): Promise<SendTo> =>
  sendToOf(await Promise.all(odinIds.map(async (odinId) => ({ odinId, answer: await askSigner(client, odinId) }))))

const inWords: Record<SignerAnswer['is'], string> = {
  ready: 'ready',
  'no app': 'does not have the app',
  'not to be sent to': 'cannot be sent to',
  'not reached': 'could not be reached',
}

export const signerAnswerInWords = (answer: SignerAnswer | undefined) => (answer ? inWords[answer.is] : 'asking…')
