import { bytesOf, type CurrentKeyOf, type EnvelopeContent } from '../envelope'
import { contentInPieces } from '../files/contentInPieces'
import { PayloadNotOpened, readPlainPieces, type ReadRange, type SigningReader } from '../files/readPayload'
import type { Signing } from '../files/storedSigning'
import { checkEnvelope, type EnvelopeCheck } from './checkEnvelope'

export type FileAnswer = 'waiting' | 'held' | 'not held' | 'not opened' | 'envelope not intact' | 'not an envelope'

export interface SigningCheck {
  files: { name: string; answer: FileAnswer }[]
  envelope?: EnvelopeCheck // none before the envelope is read
}

// Nothing is compared with an envelope that is not intact: nobody signed what it holds
export async function checkSigning(
  signing: Signing,
  reader: SigningReader,
  publishedKeyOf: CurrentKeyOf,
  show: (check: SigningCheck) => void = () => {},
): Promise<SigningCheck> {
  const answers = signing.files.map((): FileAnswer => 'waiting')
  let envelope: EnvelopeCheck | undefined
  const check = (): SigningCheck => ({ files: signing.files.map((file, i) => ({ name: file.name, answer: answers[i] })), envelope })
  show(check())

  const json = new TextDecoder().decode(await reader.envelope())
  envelope = await checkEnvelope(json, publishedKeyOf, (known) => {
    envelope = known
    show(check())
  })

  const contents = envelope.read ? envelope.contentEntries : undefined
  for (const [i, file] of signing.files.entries()) {
    if (contents) answers[i] = await answerFor(contents.find((content) => content.Name === file.name), file.storedLength, reader.rangeOf(file.key))
    else answers[i] = envelope.read ? 'envelope not intact' : 'not an envelope'
    show(check())
  }

  return check()
}

async function answerFor(content: EnvelopeContent | undefined, storedLength: number, readRange: ReadRange): Promise<FileAnswer> {
  if (!content) return 'not held'

  const read = contentInPieces(content.Name, bytesOf(content.ContentNonce))
  try {
    await readPlainPieces(storedLength, readRange, read.add)
  } catch (e) {
    if (!(e instanceof PayloadNotOpened)) throw e
    console.error(`Opening the stored ${content.Name}:`, e)
    return 'not opened'
  }

  const { ContentHash: hash, ContentLength: length } = read.content()
  return hash === content.ContentHash && length === content.ContentLength ? 'held' : 'not held'
}

const inWords: Record<FileAnswer, string> = {
  waiting: 'checking…',
  held: 'is what the envelope holds',
  'not held': 'is not what the envelope holds',
  'not opened': 'could not be opened: what is stored is not an encrypted file',
  'envelope not intact': 'was not compared: the envelope is not intact',
  'not an envelope': 'was not compared: what is stored with it is not a signed envelope',
}

export const fileAnswerInWords = (answer: FileAnswer) => inWords[answer]
