import {
  carriesKey,
  checkIntact,
  EnvelopeRefused,
  readSignedEnvelope,
  type CurrentKeyOf,
  type EnvelopeSignature,
  type SignedEnvelope,
} from '../envelope'

// Is the key a signature carries the one its identity publishes today
export type KeyAnswer =
  | { is: 'asking' }
  | { is: 'published' }
  | { is: 'another' }
  | { is: 'none published' }
  | { is: 'not reached' }
  | { is: 'no answer in time' }
  | { is: 'not asked'; reason?: string } // the reason is a sentence about the identity, or there is none to show

export interface SignerCheck {
  identity: string
  time: string
  role?: string
  key: KeyAnswer
}

export type EnvelopeCheck =
  | { read: false; problem: string }
  | {
      read: true
      intact: boolean
      problem?: string
      complete?: boolean // only for an envelope with a Signers list
      contents: { name: string; length: number }[]
      signatures: SignerCheck[]
      closures: SignerCheck[]
    }

// What an identity said when asked for its key; undefined while it has not answered
type Published = { key: string | undefined } | { failed: KeyAnswer }

/**
 * Everything the Check screen shows for a pasted envelope. What the envelope itself says is shown at once, with
 * every key as "asking"; then again as each identity answers. All identities are asked together, each once.
 */
export async function checkEnvelope(
  json: string,
  publishedKeyOf: CurrentKeyOf,
  show: (check: EnvelopeCheck) => void = () => {},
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
  const said = new Map<string, Published>()

  const signer = (signature: EnvelopeSignature): SignerCheck => ({
    identity: signature.Identity,
    time: signature.TimeStamp,
    role: signature.Role,
    key: keyAnswer(signature, said.get(signature.Identity)),
  })
  const check = (): EnvelopeCheck => ({
    read: true,
    intact,
    problem,
    complete: signed.Envelope.Signers ? complete : undefined,
    contents: signed.Envelope.Contents.map((content) => ({ name: content.Name, length: content.ContentLength })),
    signatures: signed.Signatures.map(signer),
    closures: signed.NotariusPublicus.map(signer),
  })

  show(check())

  const identities = new Set([...signed.Signatures, ...signed.NotariusPublicus].map((signature) => signature.Identity))
  await Promise.all(
    [...identities].map(async (identity) => {
      said.set(identity, await ask(publishedKeyOf, identity))
      show(check())
    }),
  )

  return check()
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

function keyAnswer(signature: EnvelopeSignature, said: Published | undefined): KeyAnswer {
  if (!said) return { is: 'asking' }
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
      return key.reason ? `could not ask ${identity}: ${key.reason}` : `could not ask ${identity}`
  }
}
