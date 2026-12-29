import { bytesOf, envelopeAsJson, type CurrentKeyOf } from '../envelope'
import type { OpenedContract, OpenedFile } from '../contracts/openContract'
import { contentInPieces } from '../files/contentInPieces'
import { readPlainPieces, type ContractReader } from '../files/readPayload'
import { checkEnvelope, keyAnswerInWords, whoseIs, type EnvelopeCheck, type SignerCheck } from './checkEnvelope'

export type FileAnswer = 'waiting' | 'held' | 'not held' | 'on its way'
export type FileCheck = { name: string; answer: FileAnswer }

export interface ContractCheck {
  files: FileCheck[] // none when the envelope is not intact: nobody signed what it holds, and nothing is compared with it
  envelope?: EnvelopeCheck
  json: string // the envelope that was checked
}

// The contract as it is on the screen: every document is compared anew, and everybody who signed is asked for their key, but when it is
// closed: its organizer confirmed them then, and is asked for the key of the closure until they said that it is theirs
export async function checkContract(
  { envelope: signed, files, documents, known: { closed } }: Pick<OpenedContract, 'envelope' | 'files' | 'documents' | 'known'>,
  reader: ContractReader,
  publishedKeyOf: CurrentKeyOf,
  show: (check: ContractCheck) => void = () => {},
): Promise<ContractCheck> {
  const json = envelopeAsJson(signed!)
  let check: ContractCheck = { files: files.map(({ name }) => ({ name, answer: documents ? 'waiting' : 'on its way' })), json }
  const add = (known: Partial<ContractCheck>) => {
    check = { ...check, ...known }
    show(check)
  }
  show(check)

  const showEnvelope = (known: EnvelopeCheck) => add({ envelope: known, ...(!(known.read && known.intact) && { files: [] }) })
  const envelope = await checkEnvelope(json, publishedKeyOf, showEnvelope, '', closed && (closed.is === 'theirs' ? 'all' : 'signatures'))
  if (!documents || !envelope.read || !envelope.intact) return check
  for (const [i, file] of files.entries()) {
    const answer = (await isHeld(file, reader)) ? 'held' : 'not held'
    add({ files: check.files.with(i, { name: file.name, answer }) })
  }
  return check
}

// Whether what came for a document is what the envelope holds. It reads the whole of it, but one that is known to be another
export async function isHeld(
  { content, stored, isAnother }: Pick<OpenedFile, 'content' | 'stored' | 'isAnother'>,
  reader: ContractReader,
  eachPiece: (piece: Uint8Array) => void = () => {},
): Promise<boolean> {
  if (!stored || isAnother) return false

  const read = contentInPieces(content.Name, bytesOf(content.ContentNonce))
  await readPlainPieces(stored.storedLength, reader.rangeOf(stored.key), (piece) => {
    read.add(piece)
    eachPiece(piece)
  })

  const { ContentHash: hash, ContentLength: length } = read.content()
  return hash === content.ContentHash && length === content.ContentLength
}

const inWords: Record<FileAnswer, string> = {
  waiting: 'checking…',
  held: 'is the file that was signed',
  'not held': 'is not the file that was signed',
  'on its way': 'was not compared: it is still on its way',
}

export const fileAnswerInWords = (answer: FileAnswer) => inWords[answer]

// Whether a signature on a contract is that of the identity it names. None when they have not signed
export function signatureInWords(identity: string, signature: SignerCheck | undefined): { words: string; is?: 'good' } {
  const key = signature?.key
  if (!key) return { words: 'has not signed yet' }
  if (key.is === 'asking') return { words: 'signed, asking them whether the signature is theirs…' }
  if (key.is === 'published') return { words: 'signed, and the signature is theirs', is: 'good' }
  if (key.is === 'closed over') return { words: 'signed, and the signature was confirmed when the contract was closed', is: 'good' }
  return { words: whoseIs(key) === 'another key' ? keyAnswerInWords(identity, key) : `signed, and could not be checked now: ${keyAnswerInWords(identity, key)}` }
}

// The same of who closed it
export function closureInWords(identity: string, { key }: SignerCheck): { words: string; is?: 'good' } {
  if (key?.is === 'asking') return { words: 'closed it, asking them whether that is so…' }
  if (key && whoseIs(key) === 'theirs') return { words: 'closed it, so it is in effect', is: 'good' }
  return { words: `closed it, and that could not be confirmed now: ${key && keyAnswerInWords(identity, key)}` }
}
