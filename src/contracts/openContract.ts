import { isHeld, isOfItsLength } from '../check/checkContract'
import { askForKeyOnce, keyAnswerInWords, whoseIs, type SignatureIs } from '../check/checkEnvelope'
import { checkIntact, dataHashOf, EnvelopeRefused, readSignedEnvelope, type CurrentKeyOf, type EnvelopeContent, type SignedEnvelope } from '../envelope'
import { readTime } from '../envelope/time'
import { whyTooMuch, type Contract } from '../files/contractFile'
import { fileContentType, type Documents, type StoredDocument } from '../files/documentsFile'
import type { ContractReader } from '../files/readPayload'
import { NotTheDocument } from '../files/refusal'
import { cut, oneLine } from '../people/name'
import { contractType } from './signAndSend'
import type { Known } from './standing'

// What an opened contract is, and what was checked of it. Three things are found one after the other: what its envelope says
// (openContract), whose the signatures in it are (askWhoSigned), and that a document is what the envelope holds, when it is
// read (wholeFile). The screen shows what is here and says no more, and what may be done goes by it too (standing.ts)

// A contract as its envelope has it. The list's own words for it are not signed, and none of them is here
export interface OpenedContract {
  known: Known // what standing.ts goes by
  envelope?: SignedEnvelope // what is shown, and so what is signed. None when what came is no envelope that can be shown
  notTrusted?: string // why not
  title?: string
  deadline?: string
  signers: { identity: string; signedAt?: string; signature?: SignatureIs }[]
  documents?: Documents // none while they are still on their way: nobody signs without them
  files: OpenedFile[]
}

export interface OpenedFile {
  key: string // another one when the envelope holds another content, or another file came for it
  name: string // as it is shown, and saved
  size: number
  content: EnvelopeContent
  stored?: StoredDocument // what came for it, if anything did
  isAnother: boolean // what came is not what the envelope holds
}

export async function openContract(contract: Contract, documents: Documents | undefined, reader: ContractReader, identity: string): Promise<OpenedContract> {
  // The cancel is the organizer's word beside the envelope, and whom it came from is the reader's own identity's
  const { uniqueId, from, cancelled } = contract
  const beside = { uniqueId, from, cancelled, documentsMissing: !documents }
  // Nothing of it is shown but that, and nobody it names is asked anything
  const notShown = (notTrusted: string): OpenedContract => ({
    known: { ...beside, signers: [], signed: [], notTrusted },
    notTrusted,
    title: 'A contract that cannot be shown',
    documents,
    signers: [],
    files: [],
  })

  let signed: SignedEnvelope
  try {
    signed = await readSignedEnvelope(await reader.envelope())
  } catch (e) {
    if (!(e instanceof EnvelopeRefused)) throw e
    return notShown(`What came with it is no signed envelope: ${oneLine(e.message)}`)
  }

  const { Signers: names = [], Contents: contents, AdditionalInfo: info = {} } = signed.Envelope
  const title = textOf(info.title)
  const deadline = timeOf(info.deadline)
  const tooMuch = whyTooMuch(
    { title: title ?? '', message: '', deadline, signers: names },
    contents.map(({ Name: name, ContentLength: size }) => ({ name, size, type: '' })),
  )
  if (tooMuch) return notShown(`Nobody can send this with this app: ${tooMuch}.`)

  // An envelope nobody has signed yet is not called intact, and is no reason not to trust it
  const { intact, problem } = signed.Signatures.length ? await checkIntact(signed) : { intact: false, problem: undefined }
  const signers = names.map((signer): OpenedContract['signers'][number] => {
    const signedAt = intact ? signed.Signatures.find((signature) => signature.Identity === signer)?.TimeStamp : undefined
    return { identity: signer, signedAt, signature: signedAt === undefined ? undefined : 'checking' }
  })
  const whoSigned = signers.filter((signer) => signer.signedAt).map((signer) => signer.identity)
  const notTrusted = whyNotTrusted(from, identity, textOf(info.organizer), names) ?? whyNotAllShown(signed) ?? (problem && oneLine(problem))

  const files = contents.map((content, i): OpenedFile => {
    const { Name: name, ContentLength: size, ContentHash: hash, ContentNonce: nonce } = content
    const stored = documents?.files.find((file) => file.name === name)
    return { key: `${documents?.fileId} ${i} ${hash} ${nonce}`, name: oneLine(name), size, content, stored, isAnother: !!stored && !isOfItsLength(content, stored) }
  })
  return knowing({
    known: {
      ...beside,
      signers: names,
      signed: whoSigned,
      signatures: Object.fromEntries(whoSigned.map((signer) => [signer, 'checking' as const])),
      dataHash: await dataHashOf(signed.Envelope),
      deadline,
      notTrusted,
    },
    envelope: signed,
    notTrusted,
    title: title && oneLine(title).trim(),
    deadline,
    signers,
    documents,
    files,
  })
}

const textOf = (value: unknown) => (typeof value === 'string' ? value : undefined)
const timeOf = (value: unknown) => (typeof value === 'string' && readTime(value) !== undefined ? value : undefined)

function whyNotTrusted(from: string, reader: string, organizer: string | undefined, signers: string[]): string | undefined {
  if (!organizer) return `It came from ${from}, and does not say who its organizer is.`
  if (organizer !== from) return `It came from ${from}, and names ${cut(oneLine(organizer))} as its organizer.`
  if (from !== reader && !signers.includes(reader)) return 'It was sent to you, and you are not on its list of signers.'
  return undefined
}

// Whoever signs, signs all of the envelope: a part that is not shown would be signed unseen
function whyNotAllShown({ Envelope: envelope, NotariusPublicus: closures }: SignedEnvelope): string | undefined {
  const { EnvelopeType: type, EnvelopeSubType: subType, AdditionalInfo: info = {} } = envelope
  const quoted = (text: string) => `“${cut(oneLine(text))}”`
  if (type !== contractType) return `What is signed with it is ${quoted(type)}, and no contract.`
  if (subType !== undefined) return `What is signed with it is a contract of the kind ${quoted(subType)}, which this app does not know.`

  const hidden = Object.keys(info).filter((name) => !['title', 'organizer', 'deadline'].includes(name))
  if (hidden.length) return `Whoever signs it also signs what it says under ${quoted(hidden.join(', '))}, which this app does not show.`
  if (info.title !== undefined && textOf(info.title) === undefined) return 'Its title is not a text.'
  if (info.deadline !== undefined && timeOf(info.deadline) === undefined) return 'Its deadline is not a time.'
  if (closures.length) return `It was closed by ${closures[0].Identity}, and this app cannot check that yet.`
  return undefined
}

// Asks everybody who signed whether the signature is theirs, and gives the contract as it is known by then after each
// answer. Nobody is asked about one that is not intact, or is not shown
export async function askWhoSigned(opened: OpenedContract, publishedKeyOf: CurrentKeyOf, show: (opened: OpenedContract) => void): Promise<void> {
  if (!opened.envelope || !opened.known.signed.length) return
  let now = opened
  await Promise.all(
    opened.envelope.Signatures.map(async (signature) => {
      const who = signature.Identity
      const key = await askForKeyOnce(publishedKeyOf, signature)
      const is = whoseIs(key)
      const notTrusted = now.notTrusted ?? (is === 'not theirs' ? `The signature in the name of ${who} is not theirs: ${keyAnswerInWords(who, key)}.` : undefined)
      now = {
        ...now,
        known: { ...now.known, signatures: { ...now.known.signatures, [who]: is }, notTrusted },
        notTrusted,
        signers: now.signers.map((signer) => (signer.identity === who ? { ...signer, signature: is } : signer)),
      }
      show(now)
    }),
  )
}

// With what is known by now of its documents: the keys of those that were read, and are not what the envelope holds
export function knowing(opened: OpenedContract, another: ReadonlySet<string> = new Set()): OpenedContract {
  const files = opened.files.map((file) => (another.has(file.key) ? { ...file, isAnother: true } : file))
  return { ...opened, files, known: { ...opened.known, documentsAnother: files.some((file) => file.isAnother) } }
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

// A document, to be shown or saved: only when it is what the envelope holds. Unless told otherwise of the type a browser opens
// nothing for: what it is comes from whoever sent it
export async function wholeFile(content: EnvelopeContent, stored: StoredDocument, reader: ContractReader, type = fileContentType): Promise<Blob> {
  // Grown a piece at a time, so the pieces are not held a second time beside it
  let whole = new Blob([], { type })
  const held = await isHeld([content], stored, reader, (piece) => {
    whole = new Blob([whole, piece as Uint8Array<ArrayBuffer>], { type })
  })
  if (!held) throw new NotTheDocument(stored)
  return whole
}
