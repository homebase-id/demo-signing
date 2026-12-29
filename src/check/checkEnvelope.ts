import {
  carriesKey,
  checkIntact,
  contentMatches,
  EnvelopeRefused,
  readSignedEnvelope,
  type CurrentKeyOf,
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
  | { is: 'closed over' } // nobody is asked again: whoever closed the envelope confirmed it

// Whose a signature is, as far as its identity has said. One with another key than they publish now can be an old one of theirs as
// well as a false one, and nobody can tell which. An identity that is not reached, or publishes no key, has said nothing
export type SignatureIs = 'checking' | 'theirs' | 'another key' | 'not checked'

export const whoseIs = ({ is }: KeyAnswer): SignatureIs =>
  is === 'asking' ? 'checking' : is === 'published' || is === 'closed over' ? 'theirs' : is === 'another' ? 'another key' : 'not checked'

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
  confirmed?: 'signatures' | 'all', // of a contract that is closed: whose the closure is may still be to be asked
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
  const toConfirm = confirmed === 'all' ? [] : confirmed ? signed.NotariusPublicus : all
  const identities = [...new Set(toConfirm.map((signature) => signature.Identity))]
  const toAsk = intact ? identities.slice(0, maxIdentitiesAsked) : []

  // Each signature's answer is worked out once, when its identity has answered
  const keys = new Map<EnvelopeSignature, KeyAnswer>()
  if (intact)
    for (const signature of all)
      keys.set(signature, !toConfirm.includes(signature) ? { is: 'closed over' } : toAsk.includes(signature.Identity) ? { is: 'asking' } : { is: 'too many to ask' })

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
    signatures: signed.Signatures.map(signer),
    closures: signed.NotariusPublicus.map(signer),
  })

  show(check())

  await Promise.all(
    toAsk.map(async (identity) => {
      const said = await ask(publishedKeyOf, identity)
      for (const signature of toConfirm) if (signature.Identity === identity) keys.set(signature, keyAnswer(signature, said))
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
      return `signed with a key ${identity} does not publish now`
    case 'none published':
      return `${identity} publishes no signing key`
    case 'not reached':
      return `could not reach ${identity}, or it is not a Homebase identity`
    case 'no answer in time':
      return `${identity} did not answer in time`
    case 'not asked':
      // js-lib's sentence names the identity itself
      return key.reason ?? `could not ask ${identity}`
    case 'closed over':
      return 'confirmed when the contract was closed'
    case 'too many to ask':
      return `not asked: this envelope names more than ${maxIdentitiesAsked} identities`
  }
}
