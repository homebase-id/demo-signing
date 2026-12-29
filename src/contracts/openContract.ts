import { checkIntact, EnvelopeRefused, readSignedEnvelope, type SignedEnvelope } from '../envelope'
import type { Contract } from '../files/contractFile'
import { fileContentType } from '../files/contractFile'
import { readPlainPieces, type ContractReader } from '../files/readPayload'
import { isPast } from './deadline'

// A contract as its envelope has it. The list's own words for it are not signed, and none of them is here
export interface OpenedContract {
  envelope?: SignedEnvelope // what is shown, and so what is signed. None when what came is no envelope
  notTrusted?: string // why not
  title?: string
  deadline?: string
  overdue: boolean
  signers: { identity: string; signedAt?: string }[]
  files: { name: string; size: number; stored?: Contract['files'][number] }[] // stored is what came for it, if anything did
  signedByAnyone: boolean
}

export async function openContract(contract: Contract, reader: ContractReader, identity: string, now?: number): Promise<OpenedContract> {
  let signed: SignedEnvelope
  try {
    signed = await readSignedEnvelope(await reader.envelope())
  } catch (e) {
    if (!(e instanceof EnvelopeRefused)) throw e
    const notTrusted = `What came with it is no signed envelope: ${e.message}`
    return { notTrusted, overdue: false, signers: [], files: [], signedByAnyone: false }
  }

  const { Signers: signers = [], Contents: contents, AdditionalInfo: info = {} } = signed.Envelope
  const textOf = (value: unknown) => (typeof value === 'string' ? value : undefined)
  const deadline = textOf(info.deadline)

  // An envelope nobody has signed yet is not called intact, and is no reason not to trust it
  const signedByAnyone = signed.Signatures.length > 0
  const { intact, problem } = signedByAnyone ? await checkIntact(signed) : { intact: false, problem: undefined }
  const timeOf = (signer: string) => (intact ? signed.Signatures.find((signature) => signature.Identity === signer)?.TimeStamp : undefined)
  const signersAndTimes = signers.map((signer) => ({ identity: signer, signedAt: timeOf(signer) }))

  return {
    envelope: signed,
    notTrusted: whyNotTrusted(contract.from, identity, textOf(info.organizer), signers) ?? problem,
    title: textOf(info.title),
    deadline,
    overdue: !!deadline && isPast(deadline, now) && signersAndTimes.some((signer) => !signer.signedAt),
    signers: signersAndTimes,
    files: contents.map(({ Name: name, ContentLength: size }) => ({ name, size, stored: contract.files.find((file) => file.name === name) })),
    signedByAnyone,
  }
}

function whyNotTrusted(from: string, reader: string, organizer: string | undefined, signers: string[]): string | undefined {
  if (!organizer) return `It came from ${from}, and does not say who its organizer is.`
  if (organizer !== from) return `It came from ${from}, and names ${organizer} as its organizer.`
  if (from !== reader && !signers.includes(reader)) return 'It was sent to you, and you are not on its list of signers.'
  return undefined
}

// The files that open in a tab, by the type the sender calls them, and as what: never as a page or an SVG, whose scripts
// would run at the app's own address
const opensAs: Record<string, string> = {
  'application/pdf': 'application/pdf',
  'image/png': 'image/png',
  'image/jpeg': 'image/jpeg',
  'text/plain': 'text/plain;charset=utf-8',
}
export const typeToOpen = ({ type }: { type: string }): string | undefined => (Object.hasOwn(opensAs, type) ? opensAs[type] : undefined)

// Unless told otherwise of the type a browser opens nothing for: what it is comes from whoever sent it
export async function wholeFile(file: Contract['files'][number], reader: ContractReader, type = fileContentType): Promise<Blob> {
  const pieces: BlobPart[] = []
  await readPlainPieces(file.storedLength, reader.rangeOf(file.key), (piece) => pieces.push(piece as Uint8Array<ArrayBuffer>))
  return new Blob(pieces, { type })
}
