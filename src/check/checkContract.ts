import { bytesOf, type CurrentKeyOf, type EnvelopeContent } from '../envelope'
import { contentInPieces } from '../files/contentInPieces'
import { readPlainPieces, type ReadRange, type ContractReader } from '../files/readPayload'
import type { Contract } from '../files/contractFile'
import { checkEnvelope, type EnvelopeCheck } from './checkEnvelope'

export type FileAnswer = 'waiting' | 'held' | 'not held' | 'not stored' | 'envelope not intact' | 'not an envelope'

export interface ContractCheck {
  files: { name: string; answer: FileAnswer }[]
  envelope?: EnvelopeCheck // none before the envelope is read
}

// Nothing is compared with an envelope that is not intact: nobody signed what it holds
export async function checkContract(
  contract: Contract,
  reader: ContractReader,
  publishedKeyOf: CurrentKeyOf,
  show: (check: ContractCheck) => void = () => {},
): Promise<ContractCheck> {
  const answers = contract.files.map((): FileAnswer => 'waiting')
  // Those the envelope holds and nothing came for: known once the envelope is read
  let missing: ContractCheck['files'] = []
  let envelope: EnvelopeCheck | undefined
  const check = (): ContractCheck => ({
    files: [...contract.files.map((file, i) => ({ name: file.name, answer: answers[i] })), ...missing],
    envelope,
  })
  show(check())

  const json = new TextDecoder().decode(await reader.envelope())
  envelope = await checkEnvelope(json, publishedKeyOf, (known) => {
    envelope = known
    show(check())
  })

  const contents = envelope.read ? envelope.contentEntries : undefined
  missing = (contents ?? [])
    .filter((content) => !contract.files.some((file) => file.name === content.Name))
    .map((content) => ({ name: content.Name, answer: 'not stored' }))
  for (const [i, file] of contract.files.entries()) {
    if (contents) answers[i] = await answerFor(contents.find((content) => content.Name === file.name), file.storedLength, reader.rangeOf(file.key))
    else answers[i] = envelope.read ? 'envelope not intact' : 'not an envelope'
    show(check())
  }

  return check()
}

async function answerFor(content: EnvelopeContent | undefined, storedLength: number, readRange: ReadRange): Promise<FileAnswer> {
  if (!content) return 'not held'

  const read = contentInPieces(content.Name, bytesOf(content.ContentNonce))
  await readPlainPieces(storedLength, readRange, read.add)

  const { ContentHash: hash, ContentLength: length } = read.content()
  return hash === content.ContentHash && length === content.ContentLength ? 'held' : 'not held'
}

const inWords: Record<FileAnswer, string> = {
  waiting: 'checking…',
  held: 'is what the envelope holds',
  'not held': 'is not what the envelope holds',
  'not stored': 'is what the envelope holds, and is not here',
  'envelope not intact': 'was not compared: the envelope is not intact',
  'not an envelope': 'was not compared: what is stored with it is not a signed envelope',
}

export const fileAnswerInWords = (answer: FileAnswer) => inWords[answer]
