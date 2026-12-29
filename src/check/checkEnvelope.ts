import {
  carriesKey,
  checkIntact,
  contentMatches,
  EnvelopeRefused,
  readSignedEnvelope,
  type CurrentKeyOf,
  type EnvelopeContent,
  type EnvelopeSignature,
  type SignedEnvelope,
} from '../envelope'

// The most identities one check asks: a pasted envelope must not decide how many hosts the browser calls
export const maxIdentitiesAsked = 20

// Is the key a signature carries the one its identity publishes today
export type KeyAnswer =
  | { is: 'asking' }
  | { is: 'published' }
  | { is: 'another' }
  | { is: 'none published' }
  | { is: 'not reached' }
  | { is: 'no answer in time' }
  | { is: 'not asked'; reason?: string } // the reason is a sentence about the identity, or there is none to show
  | { is: 'too many to ask' }

// Whose a signature is, as far as its identity has said. One that names another key is not theirs; an identity that is not
// reached has said nothing, and one that is not understood is asked about of nobody
export type SignatureIs = 'checking' | 'theirs' | 'not theirs' | 'not checked' | 'not understood'

export const whoseIs = ({ is }: KeyAnswer): SignatureIs =>
  is === 'asking' ? 'checking' : is === 'published' ? 'theirs' : is === 'another' || is === 'none published' ? 'not theirs' : 'not checked'

export interface SignerCheck {
  identity: string
  time: string
  role?: string
  key?: KeyAnswer // none for an envelope that is not intact: nothing shows the identity signed it
}

export type EnvelopeCheck =
  | { read: false; problem: string }
  | {
      read: true
      intact: boolean
      problem?: string
      complete?: boolean // only for an envelope with a Signers list
      // The name of the content the given text is, false when it is none. Only when a text was given and the
      // envelope is intact.
      givenTextIs?: string | false
      contents: { name: string; length: number }[]
      contentEntries?: EnvelopeContent[] // as the envelope has them. Only when it is intact
      signatures: SignerCheck[]
      closures: SignerCheck[]
    }

// What an identity said when asked for its key
type Published = { key: string | undefined } | { failed: KeyAnswer }

/**
 * Everything the Check screen shows for a pasted envelope. What the envelope itself says is shown at once, with
 * every key as "asking"; then again as each identity answers. The identities are asked together, each once.
 * Nobody is asked about an envelope that is not intact: a key that matches would say nothing about it.
 */
export async function checkEnvelope(
  json: string,
  publishedKeyOf: CurrentKeyOf,
  show: (check: EnvelopeCheck) => void = () => {},
  givenText = '',
): Promise<EnvelopeCheck> {
  let signed: SignedEnvelope
  try {
    signed = await readSignedEnvelope(json)
  } catch (e) {
    if (!(e instanceof EnvelopeRefused)) throw e
    const refused: EnvelopeCheck = { read: false, problem: e.message }
    show(refused)
    return refused
  }

  const { intact, complete, problem } = await checkIntact(signed)
  // Nobody signed what an envelope that is not intact holds, so a text is not compared with it
  const givenTextIs = intact && givenText.trim() ? await contentOfText(signed, givenText) : undefined
  const all = [...signed.Signatures, ...signed.NotariusPublicus]
  const identities = [...new Set(all.map((signature) => signature.Identity))]
  const toAsk = intact ? identities.slice(0, maxIdentitiesAsked) : []

  // Each signature's answer is worked out once, when its identity has answered
  const keys = new Map<EnvelopeSignature, KeyAnswer>()
  if (intact)
    for (const signature of all)
      keys.set(signature, toAsk.includes(signature.Identity) ? { is: 'asking' } : { is: 'too many to ask' })

  const signer = (signature: EnvelopeSignature): SignerCheck => ({
    identity: signature.Identity,
    time: signature.TimeStamp,
    role: signature.Role,
    key: keys.get(signature),
  })
  const check = (): EnvelopeCheck => ({
    read: true,
    intact,
    problem,
    complete: signed.Envelope.Signers ? complete : undefined,
    givenTextIs,
    contents: signed.Envelope.Contents.map((content) => ({ name: content.Name, length: content.ContentLength })),
    contentEntries: intact ? signed.Envelope.Contents : undefined,
    signatures: signed.Signatures.map(signer),
    closures: signed.NotariusPublicus.map(signer),
  })

  show(check())

  await Promise.all(
    toAsk.map(async (identity) => {
      const said = await ask(publishedKeyOf, identity)
      for (const signature of all) if (signature.Identity === identity) keys.set(signature, keyAnswer(signature, said))
      show(check())
    }),
  )

  return check()
}

// The text as UTF-8, as the Sign screen makes a content of it. A text box holds every line break as one
// character, whatever the text had when it was signed, so the two-character line break is tried too.
// One content at a time: a pasted envelope must not decide how many copies of the text are hashed at once.
async function contentOfText(signed: SignedEnvelope, text: string): Promise<string | false> {
  const oneCharacter = text.replace(/\r\n?/g, '\n')
  const twoCharacters = oneCharacter.replaceAll('\n', '\r\n')

  for (const form of new Set([oneCharacter, twoCharacters])) {
    const bytes = new TextEncoder().encode(form)
    for (const content of signed.Envelope.Contents) if (await contentMatches(content, bytes)) return content.Name
  }
  return false
}

// Whether the key a signature carries is the one its identity publishes, asked of that identity now
export const askForKey = async (publishedKeyOf: CurrentKeyOf, signature: EnvelopeSignature): Promise<KeyAnswer> =>
  keyAnswer(signature, await ask(publishedKeyOf, signature.Identity))

// The same, asked once while the page is loaded: a key that is confirmed stays so, and any other answer is asked for again the
// next time, as an identity may be reached by then, or publish another key
const askedFor = new Map<string, Promise<KeyAnswer>>()
export function askForKeyOnce(publishedKeyOf: CurrentKeyOf, signature: EnvelopeSignature): Promise<KeyAnswer> {
  const key = `${signature.Identity} ${signature.PublicKeyJwkBase64Url}`
  const asked = askedFor.get(key) ?? askForKey(publishedKeyOf, signature)
  askedFor.set(key, asked)
  asked.then((answer) => answer.is !== 'published' && askedFor.delete(key))
  return asked
}

async function ask(publishedKeyOf: CurrentKeyOf, identity: string): Promise<Published> {
  try {
    return { key: await publishedKeyOf(identity) }
  } catch (e) {
    // The browser's own words are for developers: they go to the console, the screen gets a kind
    console.error(`Asking ${identity} for its signing key:`, e)

    if (e instanceof TypeError) return { failed: { is: 'not reached' } }
    if ((e as { name?: string } | undefined)?.name === 'TimeoutError') return { failed: { is: 'no answer in time' } }
    // js-lib's own errors are plain ones, and sentences about the identity
    return { failed: { is: 'not asked', reason: e instanceof Error && e.name === 'Error' ? e.message : undefined } }
  }
}

function keyAnswer(signature: EnvelopeSignature, said: Published): KeyAnswer {
  if ('failed' in said) return said.failed
  if (said.key === undefined) return { is: 'none published' }
  return { is: carriesKey(signature, said.key) ? 'published' : 'another' }
}

export function keyAnswerInWords(identity: string, key: KeyAnswer): string {
  switch (key.is) {
    case 'asking':
      return `asking ${identity}…`
    case 'published':
      return `the key matches the one ${identity} publishes`
    case 'another':
      return `not the key ${identity} publishes today`
    case 'none published':
      return `${identity} publishes no signing key`
    case 'not reached':
      return `could not reach ${identity}, or it is not a Homebase identity`
    case 'no answer in time':
      return `${identity} did not answer in time`
    case 'not asked':
      // js-lib's sentence names the identity itself
      return key.reason ?? `could not ask ${identity}`
    case 'too many to ask':
      return `not asked: this envelope names more than ${maxIdentitiesAsked} identities`
  }
}
