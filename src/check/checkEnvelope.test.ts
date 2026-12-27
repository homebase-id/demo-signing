import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { canonicalJson, type CurrentKeyOf } from '../envelope'
import { closuresOf, keysOfTheVectors, signedEnvelopeText, signerWithANewKey, treeOf } from '../envelope/testSupport'
import { envelopeAsJson, signText } from '../sign/signText'
import { checkEnvelope, keyAnswerInWords, type EnvelopeCheck } from './checkEnvelope'

const odin = 'odin.valhalla.com'
const thor = 'thor.valhalla.com'
const notarius = 'notarius.odin.earth'

const twoSignersClosed = signedEnvelopeText('valid/two-signers-closed.json')

describe('checking a pasted envelope', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('shows an intact envelope: complete, its contents, and each signer and closure with a key that matches', async () => {
    expect(await checkEnvelope(twoSignersClosed, keysOfTheVectors)).toEqual({
      read: true,
      intact: true,
      complete: true,
      contents: [{ name: 'contract.txt', length: 34 }],
      signatures: [
        { identity: odin, time: '2026-12-26T14:17:02Z', role: 'seller', key: { is: 'published' } },
        { identity: thor, time: '2026-12-26T14:18:40Z', role: 'buyer', key: { is: 'published' } },
      ],
      closures: [{ identity: notarius, time: '2026-12-26T14:20:00Z', key: { is: 'published' } }],
    })
  })

  it('shows an envelope this app signed', async () => {
    const key = await signerWithANewKey('frodo.dotyou.cloud')
    const shown = envelopeAsJson(await signText('Hello', key))

    const result = await checkEnvelope(shown, async () => key.publicKeyJwk)

    expect(result).toMatchObject({
      read: true,
      intact: true,
      contents: [{ name: 'text', length: 5 }],
      signatures: [{ identity: 'frodo.dotyou.cloud', key: { is: 'published' } }],
      closures: [],
    })
    expect(result.read && result.complete, 'no Signers list, so nothing to say about complete').toBeUndefined()
    expect(result.read && result.signatures[0].role).toBeUndefined()
  })

  it('says not complete while somebody on the Signers list has not signed', async () => {
    expect(await checkEnvelope(signedEnvelopeText('valid/one-of-two-signed.json'), keysOfTheVectors)).toMatchObject({
      intact: true,
      complete: false,
    })
  })

  it('says a changed envelope is not intact, and why', async () => {
    const key = await signerWithANewKey(odin)
    const shown = envelopeAsJson(await signText('Hello', key))
    const changed = shown.replace('"EnvelopeSubType": "text"', '"EnvelopeSubType": "test"')
    expect(changed).not.toBe(shown)

    expect(await checkEnvelope(changed, async () => key.publicKeyJwk)).toMatchObject({
      read: true,
      intact: false,
      problem: 'The signature of odin.valhalla.com does not cover this envelope',
      signatures: [{ identity: odin, key: { is: 'published' } }],
    })
    expect(await checkEnvelope(signedEnvelopeText('invalid/changed-role.json'), keysOfTheVectors)).toMatchObject({
      intact: false,
      complete: false,
      problem: 'The signature of odin.valhalla.com does not verify',
    })
  })

  it.each([
    ['nothing', ''],
    ['no JSON', 'Dear Sam,'],
    ['JSON that is no signed envelope', '{"hello":"world"}'],
    ['an envelope of a version it does not know', signedEnvelopeText('invalid/unknown-version.json')],
  ])('says %s could not be read, and why', async (_, pasted) => {
    const result = await checkEnvelope(pasted, keysOfTheVectors)

    expect(result.read).toBe(false)
    expect(!result.read && result.problem.length).toBeGreaterThan(10)
  })

  it('says so when a signer publishes another key than the one in the signature', async () => {
    const another = (await signerWithANewKey(thor)).publicKeyJwk
    const published: CurrentKeyOf = async (identity) => (identity === thor ? another : keysOfTheVectors(identity))

    const result = await checkEnvelope(twoSignersClosed, published)

    expect(result).toMatchObject({
      intact: true,
      signatures: [{ key: { is: 'published' } }, { identity: thor, key: { is: 'another' } }],
      closures: [{ key: { is: 'published' } }],
    })
    // the vector signed in thor's name with loki's key
    expect(await checkEnvelope(signedEnvelopeText('valid/key-not-confirmed.json'), keysOfTheVectors)).toMatchObject({
      intact: true,
      signatures: [{ key: { is: 'published' } }, { identity: thor, key: { is: 'another' } }],
    })
  })

  it('says so when a signer publishes no signing key', async () => {
    const published: CurrentKeyOf = async (identity) => (identity === odin ? undefined : keysOfTheVectors(identity))

    expect(await checkEnvelope(twoSignersClosed, published)).toMatchObject({
      intact: true,
      signatures: [{ identity: odin, key: { is: 'none published' } }, { key: { is: 'published' } }],
    })
  })

  it('says what kept it from asking an identity, not the browser’s words, and still shows the rest', async () => {
    const browsersWords = new TypeError('Failed to fetch')
    const published: CurrentKeyOf = async (identity) => {
      if (identity === notarius) throw browsersWords
      if (identity === thor) throw new DOMException('signal timed out', 'TimeoutError')
      return keysOfTheVectors(identity)
    }

    expect(await checkEnvelope(twoSignersClosed, published)).toMatchObject({
      intact: true,
      signatures: [{ key: { is: 'published' } }, { identity: thor, key: { is: 'no answer in time' } }],
      closures: [{ identity: notarius, key: { is: 'not reached' } }],
    })
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining(notarius), browsersWords)
  })

  it.each([
    ['a sentence js-lib wrote about the identity', new Error('odin.valhalla.com answered 500 when asked for its signing key'), 'odin.valhalla.com answered 500 when asked for its signing key'],
    ['an error of another kind', new SyntaxError('Unexpected token < in JSON at position 0'), undefined],
    ['an abort', new DOMException('The user aborted a request.', 'AbortError'), undefined],
    ['something that is no error', 'oops', undefined],
  ])('gives %s as the reason only when it is a sentence to show', async (_, error, reason) => {
    const result = await checkEnvelope(signedEnvelopeText('valid/one-signer.json'), () => Promise.reject(error))

    expect(result.read && result.signatures[0].key).toEqual({ is: 'not asked', reason })
  })

  it('shows what the envelope itself says at once, and each key as its identity answers', async () => {
    const answers = new Map<string, (key: string | undefined) => void>()
    const published: CurrentKeyOf = (identity) => new Promise((resolve) => answers.set(identity, resolve))
    const shown: EnvelopeCheck[] = []
    const keysShown = () => {
      const last = shown.at(-1)
      return last?.read ? [...last.signatures, ...last.closures].map((signer) => signer.key.is) : []
    }

    const checking = checkEnvelope(twoSignersClosed, published, (check) => shown.push(check))
    await vi.waitFor(() => expect(shown.length).toBe(1))

    // Nobody has answered: the result is there, and everybody was asked together, the notarius too
    expect(shown[0]).toMatchObject({ read: true, intact: true, complete: true, contents: [{ name: 'contract.txt', length: 34 }] })
    expect(keysShown()).toEqual(['asking', 'asking', 'asking'])
    expect([...answers.keys()].sort()).toEqual([notarius, odin, thor])

    answers.get(notarius)!(await keysOfTheVectors(notarius))
    await vi.waitFor(() => expect(shown.length).toBe(2))
    expect(keysShown()).toEqual(['asking', 'asking', 'published'])

    answers.get(odin)!(undefined)
    await vi.waitFor(() => expect(shown.length).toBe(3))
    expect(keysShown()).toEqual(['none published', 'asking', 'published'])

    answers.get(thor)!(await keysOfTheVectors(thor))
    expect(await checking).toEqual(shown.at(-1))
    expect(keysShown()).toEqual(['none published', 'published', 'published'])
  })

  it('shows an envelope it could not read once, and asks nobody', async () => {
    const shown: EnvelopeCheck[] = []
    let asked = 0

    await checkEnvelope(
      signedEnvelopeText('invalid/too-many-closures.json'),
      async () => {
        asked++
        return undefined
      },
      (check) => shown.push(check),
    )

    expect(shown).toEqual([{ read: false, problem: 'NotariusPublicus holds 101 closures: an envelope carries at most 100 closures' }])
    expect(asked).toBe(0)
  })

  it('asks each identity once, however many times it has signed or closed', async () => {
    const tree = treeOf('invalid/too-many-closures.json')
    closuresOf(tree).pop()
    const asked: string[] = []

    const result = await checkEnvelope(canonicalJson(tree), async (identity) => {
      asked.push(identity)
      return keysOfTheVectors(identity)
    })

    expect(result.read && result.closures.length).toBe(100)
    expect(result.read && result.closures.every((closure) => closure.key.is === 'published')).toBe(true)
    expect(asked.sort(), 'three identities for one signature and a hundred closures').toEqual(['notarius.asgard.earth', notarius, odin])
  })

  it('puts each answer about a key in words', () => {
    expect(keyAnswerInWords(odin, { is: 'published' })).toBe('the key matches the one odin.valhalla.com publishes')
    expect(keyAnswerInWords(odin, { is: 'another' })).toBe('not the key odin.valhalla.com publishes today')
    expect(keyAnswerInWords(odin, { is: 'none published' })).toBe('odin.valhalla.com publishes no signing key')
    expect(keyAnswerInWords(odin, { is: 'asking' })).toBe('asking odin.valhalla.com…')
    expect(keyAnswerInWords(odin, { is: 'not reached' })).toBe('could not reach odin.valhalla.com, or it is not a Homebase identity')
    expect(keyAnswerInWords(odin, { is: 'no answer in time' })).toBe('odin.valhalla.com did not answer in time')
    expect(keyAnswerInWords('1.2', { is: 'not asked', reason: 'Not a domain name: 1.2' })).toBe('could not ask 1.2: Not a domain name: 1.2')
    expect(keyAnswerInWords(odin, { is: 'not asked' })).toBe('could not ask odin.valhalla.com')
  })
})
