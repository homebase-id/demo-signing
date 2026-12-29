import { bytesOf, type CurrentKeyOf, type EnvelopeContent } from '../envelope'
import { contentInPieces } from '../files/contentInPieces'
import { readPlainPieces, storedLengthOf, type ContractReader } from '../files/readPayload'
import type { Contract } from '../files/contractFile'
import type { Documents, StoredDocument } from '../files/documentsFile'
import { checkEnvelope, keyAnswerInWords, type EnvelopeCheck, type SignerCheck } from './checkEnvelope'

export type FileAnswer = 'waiting' | 'held' | 'not held' | 'not stored' | 'on its way' | 'envelope not intact' | 'not an envelope'
export type FileCheck = { name: string; answer: FileAnswer }

export interface ContractCheck {
  files: FileCheck[]
  envelope?: EnvelopeCheck // none before the envelope is read
  json?: string // the envelope as it is stored, with it
}

// Nothing is compared with an envelope that is not intact: nobody signed what it holds
export async function checkContract(
  contract: Contract,
  documents: Documents | undefined,
  reader: ContractReader,
  publishedKeyOf: CurrentKeyOf,
  show: (check: ContractCheck) => void = () => {},
): Promise<ContractCheck> {
  const allAre = (answer: FileAnswer) => contract.files.map(({ name }) => ({ name, answer }))
  let check: ContractCheck = { files: allAre('waiting') }
  const add = (known: Partial<ContractCheck>) => {
    check = { ...check, ...known }
    show(check)
  }
  show(check)

  const json = new TextDecoder().decode(await reader.envelope())
  const envelope = await checkEnvelope(json, publishedKeyOf, (known) => add({ envelope: known, json }))

  if (!envelope.read) add({ files: allAre('not an envelope') })
  else if (!envelope.contentEntries) add({ files: allAre('envelope not intact') })
  else if (!documents) add({ files: envelope.contentEntries.map(({ Name: name }) => ({ name, answer: 'on its way' })) })
  else await compareFiles(envelope.contentEntries, documents.files, reader, (files) => add({ files }))
  return check
}

/**
 * Every file against the content of its name in the envelope, and every content nothing came for. That is said too of a
 * second content of one name: a name is one file on the screen, so nobody would see that there are two.
 */
export async function compareFiles(
  contents: EnvelopeContent[],
  files: StoredDocument[],
  reader: ContractReader,
  show: (files: FileCheck[]) => void = () => {},
): Promise<FileCheck[]> {
  const checks: FileCheck[] = [
    ...files.map(({ name }): FileCheck => ({ name, answer: 'waiting' })),
    ...notStored(contents, files).map((name): FileCheck => ({ name, answer: 'not stored' })),
  ]
  show([...checks])

  for (const [i, file] of files.entries()) {
    checks[i] = { name: file.name, answer: (await isHeld(contents, file, reader)) ? 'held' : 'not held' }
    show([...checks])
  }
  return checks
}

export const notStored = (contents: EnvelopeContent[], files: StoredDocument[]): string[] =>
  contents.map((content) => content.Name).filter((name, i, names) => !files.some((file) => file.name === name) || names.indexOf(name) < i)

// Whether the file can be the content, by its length alone: what is stored of it is the content encrypted
export const isOfItsLength = (content: EnvelopeContent, { storedLength }: StoredDocument): boolean => storedLength === storedLengthOf(content.ContentLength)

// Reads the whole file, but one of a name the envelope does not have, or of a length its content cannot be stored in
export async function isHeld(
  contents: EnvelopeContent[],
  file: StoredDocument,
  reader: ContractReader,
  eachPiece: (piece: Uint8Array) => void = () => {},
): Promise<boolean> {
  const content = contents.find((one) => one.Name === file.name)
  if (!content || !isOfItsLength(content, file)) return false

  const read = contentInPieces(content.Name, bytesOf(content.ContentNonce))
  await readPlainPieces(file.storedLength, reader.rangeOf(file.key), (piece) => {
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
  'not stored': 'was signed, and did not come with this contract',
  'on its way': 'was not compared: it is still on its way',
  'envelope not intact': 'was not compared: the signatures do not hold',
  'not an envelope': 'was not compared: no signed envelope came with it',
}

export const fileAnswerInWords = (answer: FileAnswer) => inWords[answer]

// Whether a signature on a contract is that of the identity it names. None when they have not signed
export function signatureInWords(identity: string, signature: SignerCheck | undefined): { words: string; is?: 'good' | 'bad' } {
  const key = signature?.key
  if (!key) return { words: 'has not signed yet' }
  if (key.is === 'asking') return { words: 'signed, asking them whether the signature is theirs…' }
  if (key.is === 'published') return { words: 'signed, and the signature is theirs', is: 'good' }
  return { words: `the signature is not known to be theirs: ${keyAnswerInWords(identity, key)}`, is: 'bad' }
}
