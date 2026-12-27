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
      textMatches?: boolean // only when a text was given, and the envelope is intact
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
 * A text given with it is compared with what the envelope holds: is it, to the letter, what was signed.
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
  const textMatches = intact && givenText ? await holdsText(signed, givenText) : undefined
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
    textMatches,
    contents: signed.Envelope.Contents.map((content) => ({ name: content.Name, length: content.ContentLength })),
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

// Whether one of the envelope's contents is this text as UTF-8, as the Sign screen makes it
async function holdsText(signed: SignedEnvelope, text: string): Promise<boolean> {
  const bytes = new TextEncoder().encode(text)
  const matches = await Promise.all(signed.Envelope.Contents.map((content) => contentMatches(content, bytes)))
  return matches.includes(true)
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
