import { readSignedEnvelope, type CurrentKeyOf, type EnvelopeContent } from '../envelope'
import { bytesOf } from '../envelope/read'
import { contentInPieces } from '../files/contentInPieces'
import { PayloadNotOpened, readPlainPieces, type ReadRange } from '../files/readPayload'
import type { Signing } from '../files/storedSigning'
import { checkEnvelope, type EnvelopeCheck } from './checkEnvelope'

// Is a stored file what the envelope stored with it holds
export type FileAnswer =
  | { is: 'waiting' }
  | { is: 'held' }
  | { is: 'not held' }
  | { is: 'not opened' } // its stored bytes are not an encrypted file: nothing can be said of what they hold
  | { is: 'not compared' } // nobody signed what the envelope holds, or there is no envelope

export interface SigningCheck {
  files: { name: string; answer: FileAnswer }[]
  envelope?: EnvelopeCheck // none before the envelope is read
}

// How the payloads of the signing are read from the identity
export interface SigningReader {
  envelope: () => Promise<Uint8Array>
  rangeOf: (payloadKey: string) => ReadRange
}

/**
 * Everything the Check screen shows for a stored signing: for the envelope what it shows for a pasted one, and for
 * each file whether it is what the envelope holds. What is known is shown as it comes. The files are read one after
 * another, in ranges. Nothing is compared with an envelope that is not intact: nobody signed what it holds.
 */
export async function checkSigning(
  signing: Signing,
  reader: SigningReader,
  publishedKeyOf: CurrentKeyOf,
  show: (check: SigningCheck) => void = () => {},
): Promise<SigningCheck> {
  const answers = signing.files.map((): FileAnswer => ({ is: 'waiting' }))
  let envelope: EnvelopeCheck | undefined
  const check = (): SigningCheck => ({ files: signing.files.map((file, i) => ({ name: file.name, answer: answers[i] })), envelope })
  show(check())

  const json = new TextDecoder().decode(await reader.envelope())
  envelope = await checkEnvelope(json, publishedKeyOf, (known) => {
    envelope = known
    show(check())
  })

  const contents = envelope.read && envelope.intact ? (await readSignedEnvelope(json)).Envelope.Contents : undefined
  for (const [i, file] of signing.files.entries()) {
    if (!contents) answers[i] = { is: 'not compared' }
    else answers[i] = await answerFor(contents.find((content) => content.Name === file.name), file.storedLength, reader.rangeOf(file.key))
    show(check())
  }

  return check()
}

async function answerFor(content: EnvelopeContent | undefined, storedLength: number, readRange: ReadRange): Promise<FileAnswer> {
  if (!content) return { is: 'not held' }

  const read = contentInPieces(content.Name, bytesOf(content.ContentNonce))
  try {
    await readPlainPieces(storedLength, readRange, read.add)
  } catch (e) {
    if (!(e instanceof PayloadNotOpened)) throw e
    console.error(`Opening the stored ${content.Name}:`, e)
    return { is: 'not opened' }
  }

  const { ContentHash: hash, ContentLength: length } = read.content()
  return { is: hash === content.ContentHash && length === content.ContentLength ? 'held' : 'not held' }
}

export function fileAnswerInWords(answer: FileAnswer, envelope: EnvelopeCheck | undefined): string {
  switch (answer.is) {
    case 'waiting':
      return 'checking…'
    case 'held':
      return 'is what the envelope holds'
    case 'not held':
      return 'is not what the envelope holds'
    case 'not opened':
      return 'could not be opened: what is stored is not an encrypted file'
    case 'not compared':
      return envelope?.read
        ? 'was not compared: the envelope is not intact'
        : 'was not compared: what is stored with it is not a signed envelope'
  }
}
