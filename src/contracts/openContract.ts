import { checkIntact, EnvelopeRefused, readSignedEnvelope, type SignedEnvelope } from '../envelope'
import type { Contract } from '../files/contractFile'
import { fileContentType, type Documents, type StoredDocument } from '../files/documentsFile'
import { readPlainPieces, type ContractReader } from '../files/readPayload'
import type { Known } from './standing'

// A contract as its envelope has it. The list's own words for it are not signed, and none of them is here
export interface OpenedContract {
  known: Known // what standing.ts goes by
  envelope?: SignedEnvelope // what is shown, and so what is signed. None when what came is no envelope
  notTrusted?: string // why not
  title?: string
  deadline?: string
  signers: { identity: string; signedAt?: string }[]
  documents?: Documents // none while they are still on their way: nobody signs without them
  files: { name: string; size: number; stored?: StoredDocument }[] // stored is what came for it, if anything did
}

export async function openContract(contract: Contract, documents: Documents | undefined, reader: ContractReader, identity: string): Promise<OpenedContract> {
  // The cancel is the organizer's word beside the envelope, and whom it came from is the reader's own identity's
  const { uniqueId, from, cancelled } = contract
  const beside = { uniqueId, from, cancelled, documentsMissing: !documents }

  let signed: SignedEnvelope
  try {
    signed = await readSignedEnvelope(await reader.envelope())
  } catch (e) {
    if (!(e instanceof EnvelopeRefused)) throw e
    const notTrusted = `What came with it is no signed envelope: ${e.message}`
    return { known: { ...beside, signers: [], signed: [], notTrusted }, notTrusted, documents, signers: [], files: [] }
  }

  const { Signers: names = [], Contents: contents, AdditionalInfo: info = {} } = signed.Envelope
  const textOf = (value: unknown) => (typeof value === 'string' ? value : undefined)

  // An envelope nobody has signed yet is not called intact, and is no reason not to trust it
  const { intact, problem } = signed.Signatures.length ? await checkIntact(signed) : { intact: false, problem: undefined }
  const timeOf = (signer: string) => (intact ? signed.Signatures.find((signature) => signature.Identity === signer)?.TimeStamp : undefined)

  const signers = names.map((signer) => ({ identity: signer, signedAt: timeOf(signer) }))
  const notTrusted = whyNotTrusted(from, identity, textOf(info.organizer), names) ?? problem
  const deadline = textOf(info.deadline)
  return {
    known: { ...beside, signers: names, signed: signers.filter((signer) => signer.signedAt).map((signer) => signer.identity), deadline, notTrusted },
    envelope: signed,
    notTrusted,
    title: textOf(info.title),
    deadline,
    signers,
    documents,
    files: contents.map(({ Name: name, ContentLength: size }) => ({ name, size, stored: documents?.files.find((file) => file.name === name) })),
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
export async function wholeFile(file: StoredDocument, reader: ContractReader, type = fileContentType): Promise<Blob> {
  // Grown a piece at a time, so the pieces are not held a second time beside it
  let whole = new Blob([], { type })
  await readPlainPieces(file.storedLength, reader.rangeOf(file.key), (piece) => {
    whole = new Blob([whole, piece as Uint8Array<ArrayBuffer>], { type })
  })
  return whole
}
