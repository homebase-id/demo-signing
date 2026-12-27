import {
  carriesKey,
  checkIntact,
  EnvelopeRefused,
  readSignedEnvelope,
  type CurrentKeyOf,
  type EnvelopeSignature,
} from '../envelope'

// Is the key a signature carries the one its identity publishes today
export type KeyAnswer = { is: 'published' } | { is: 'another' } | { is: 'none published' } | { is: 'not asked'; reason: string }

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

// Everything the Check screen shows for a pasted envelope. Each identity is asked for its key once
export async function checkEnvelope(json: string, publishedKeyOf: CurrentKeyOf): Promise<EnvelopeCheck> {
  let signed
  try {
    signed = await readSignedEnvelope(json)
  } catch (e) {
    if (e instanceof EnvelopeRefused) return { read: false, problem: e.message }
    throw e
  }

  const { intact, complete, problem } = await checkIntact(signed)

  const asked = new Map<string, Promise<{ key: string | undefined } | { reason: string }>>()
  const ask = (identity: string) => {
    if (!asked.has(identity))
      asked.set(
        identity,
        publishedKeyOf(identity).then(
          (key) => ({ key }),
          (e: unknown) => ({ reason: e instanceof Error ? e.message : String(e) }),
        ),
      )
    return asked.get(identity)!
  }

  const check = async (signature: EnvelopeSignature): Promise<SignerCheck> => {
    const answer = await ask(signature.Identity)
    const key: KeyAnswer =
      'reason' in answer
        ? { is: 'not asked', reason: answer.reason }
        : answer.key === undefined
          ? { is: 'none published' }
          : { is: carriesKey(signature, answer.key) ? 'published' : 'another' }

    return {
      identity: signature.Identity,
      time: signature.TimeStamp,
      ...(signature.Role !== undefined && { role: signature.Role }),
      key,
    }
  }

  return {
    read: true,
    intact,
    ...(problem !== undefined && { problem }),
    ...(signed.Envelope.Signers && { complete }),
    contents: signed.Envelope.Contents.map((content) => ({ name: content.Name, length: content.ContentLength })),
    signatures: await Promise.all(signed.Signatures.map(check)),
    closures: await Promise.all(signed.NotariusPublicus.map(check)),
  }
}

export function keyAnswerInWords(identity: string, key: KeyAnswer): string {
  switch (key.is) {
    case 'published':
      return `the key matches the one ${identity} publishes`
    case 'another':
      return `not the key ${identity} publishes today`
    case 'none published':
      return `${identity} publishes no signing key`
    case 'not asked':
      return `could not ask ${identity}: ${key.reason}`
  }
}
