import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  envelopeAsJson,
  canonicalJson,
  carriesKey,
  contentFromBytes,
  createEnvelope,
  signEnvelope,
  writeSignedEnvelope,
  type CurrentKeyOf,
  type Signer,
} from '../envelope'
import { closuresOf, envelopeOf, keysOfTheVectors, signedEnvelopeText, signerWithANewKey, treeOf, utf8 } from '../envelope/testSupport'
import { signText } from '../sign/signText'
import { checkEnvelope, keyAnswerInWords, maxIdentitiesAsked, type EnvelopeCheck } from './checkEnvelope'

// The envelope module as it is, with its comparing of keys counted
vi.mock('../envelope', async (importOriginal) => {
  const envelope = await importOriginal<typeof import('../envelope')>()
  return { ...envelope, carriesKey: vi.fn(envelope.carriesKey) }
})

const odin = 'odin.valhalla.com'
const thor = 'thor.valhalla.com'
const notarius = 'notarius.odin.earth'

const twoSignersClosed = signedEnvelopeText('valid/two-signers-closed.json')

// What the check says of a text given with an envelope the signer's key matches
const givenTextIs = async (envelope: string, signer: Signer, text?: string) => {
  const result = await checkEnvelope(envelope, async () => signer.publicKeyJwk, undefined, text)
  return result.read ? result.givenTextIs : 'not read'
}

describe('checking a pasted envelope', () => {
  beforeEach(() => {
    vi.mocked(carriesKey).mockClear()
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
      contentEntries: envelopeOf(treeOf('valid/two-signers-closed.json')).Contents,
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

  it('says whether a text given with the envelope is what the envelope holds', async () => {
    const key = await signerWithANewKey(odin)
    const shown = envelopeAsJson(await signText('Dear Sam,\nmeet me at the Prancing Pony.', key))

    expect(await givenTextIs(shown, key, 'Dear Sam,\nmeet me at the Prancing Pony.')).toBe('text')
    expect(await givenTextIs(shown, key, 'Dear Sam,\nmeet me at the Green Dragon.')).toBe(false)
    expect(await givenTextIs(shown, key, 'Dear Sam,\nmeet me at the Prancing Pony.\n'), 'a line break more').toBe(false)
    expect(await givenTextIs(shown, key, 'Dear Sam,\nmeet me at the Prancing Pony. '), 'a space more').toBe(false)
  })

  it.each([
    ['no text', undefined],
    ['an empty box', ''],
    ['a box with only a line break and a space', '\n '],
  ])('says nothing about a text for %s', async (_, text) => {
    const key = await signerWithANewKey(odin)
    const shown = envelopeAsJson(await signText('Hello', key))

    expect(await givenTextIs(shown, key, text)).toBeUndefined()
  })

  // A text box gives every line break as one character, whichever the signed text had
  it.each([
    ['one character, given with one', 'a\nb\n', 'a\nb\n', 'text'],
    ['two characters, given with one', 'a\r\nb\r\n', 'a\nb\n', 'text'],
    ['one character, given with two', 'a\nb\n', 'a\r\nb\r\n', 'text'],
    ['two characters, given with two', 'a\r\nb\r\n', 'a\r\nb\r\n', 'text'],
    ['two characters, given with a line break less', 'a\r\nb\r\n', 'a\nb', false],
    ['both kinds mixed, which no text box can give', 'a\r\nb\n', 'a\nb\n', false],
  ])('takes the two kinds of line break as the same: signed with %s', async (_, signedText, given, expected) => {
    const key = await signerWithANewKey(odin)
    const shown = envelopeAsJson(await signText(signedText, key))

    expect(await givenTextIs(shown, key, given)).toBe(expected)
  })

  it('compares a text with no envelope that is not intact: nobody signed what it holds', async () => {
    const key = await signerWithANewKey(odin)
    const shown = envelopeAsJson(await signText('Hello', key))
    const changed = shown.replace('"EnvelopeSubType": "text"', '"EnvelopeSubType": "test"')
    expect(changed).not.toBe(shown)

    expect(await givenTextIs(shown, key, 'Hello')).toBe('text')
    expect(await givenTextIs(changed, key, 'Hello')).toBeUndefined()
  })

  it('names the content a text is, whichever of several it is', async () => {
    const key = await signerWithANewKey(odin)
    const contents = [await contentFromBytes('terms', utf8('first')), await contentFromBytes('annex', utf8('second'))]
    const shown = envelopeAsJson(await signEnvelope(createEnvelope({ type: 'document', subType: 'text', contents }), key))

    expect(await givenTextIs(shown, key, 'first')).toBe('terms')
    expect(await givenTextIs(shown, key, 'second')).toBe('annex')
    expect(await givenTextIs(shown, key, 'third')).toBe(false)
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

    const result = await checkEnvelope(changed, async () => key.publicKeyJwk)
    expect(result).toMatchObject({
      read: true,
      intact: false,
      problem: 'The signature of odin.valhalla.com does not cover this envelope',
      contents: [{ name: 'text', length: 5 }],
    })
    expect(result.read && result.contentEntries, 'nobody signed these entries: they are not handed on').toBeUndefined()
    expect(await checkEnvelope(signedEnvelopeText('invalid/changed-role.json'), keysOfTheVectors)).toMatchObject({
      intact: false,
      complete: false,
      problem: 'The signature of odin.valhalla.com does not verify',
    })
  })

  // Anyone can copy a real signature of somebody onto an envelope of their own: its key matches, and says nothing
  it.each([
    ['a signature of another envelope put on it', 'invalid/changed-content-hash.json', [odin, thor, notarius]],
    ['a signature added after it was closed', 'invalid/signature-added-after-closure.json', [odin, thor, notarius]],
    ['a signer outside its list', 'invalid/signer-outside-the-list.json', [odin, 'loki.valhalla.com']],
  ])('gives no answer about any key and asks nobody when the envelope is not intact: %s', async (_, path, names) => {
    const asked: string[] = []
    const shown: EnvelopeCheck[] = []

    const result = await checkEnvelope(
      signedEnvelopeText(path),
      async (identity) => {
        asked.push(identity)
        return keysOfTheVectors(identity)
      },
      (check) => shown.push(check),
    )

    expect(asked).toEqual([])
    expect(carriesKey).not.toHaveBeenCalled()
    expect(shown).toEqual([result])
    expect(result.read && result.intact).toBe(false)
    const signers = result.read ? [...result.signatures, ...result.closures] : []
    expect(signers.map((signer) => signer.identity).sort()).toEqual([...names].sort())
    expect(signers.map((signer) => signer.key)).toEqual(names.map(() => undefined))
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
      return last?.read ? [...last.signatures, ...last.closures].map((signer) => signer.key?.is) : []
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
    expect(result.read && result.closures.every((closure) => closure.key?.is === 'published')).toBe(true)
    expect(asked.sort(), 'three identities for one signature and a hundred closures').toEqual(['notarius.asgard.earth', notarius, odin])
    expect(carriesKey, 'each key is compared once, not on every redraw').toHaveBeenCalledTimes(101)
  })

  it('asks the first twenty identities an envelope names and no more', async () => {
    const signers: Signer[] = []
    for (let i = 1; i <= maxIdentitiesAsked + 2; i++)
      signers.push(await signerWithANewKey(`signer${String(i).padStart(2, '0')}.example.com`))
    let signed = createEnvelope({ type: 'document', contents: [await contentFromBytes('text', utf8('Hello'))] })
    for (const signer of signers) signed = await signEnvelope(signed, { ...signer, time: new Date(Date.UTC(2026, 11, 26, 14, 17, 2)) })
    const asked: string[] = []

    const result = await checkEnvelope(await writeSignedEnvelope(signed), async (identity) => {
      asked.push(identity)
      return signers.find((signer) => signer.identity === identity)?.publicKeyJwk
    })

    // Signed in the same second, so the order of the signatures is the order of the names
    const names = signers.map((signer) => signer.identity)
    expect(result.read && result.intact).toBe(true)
    expect(asked).toEqual(names.slice(0, 20))
    expect(result.read && result.signatures.map((signer) => signer.key?.is)).toEqual([
      ...names.slice(0, 20).map(() => 'published'),
      'too many to ask',
      'too many to ask',
    ])
  })

  it('puts each answer about a key in words', () => {
    expect(keyAnswerInWords(odin, { is: 'published' })).toBe('the key matches the one odin.valhalla.com publishes')
    expect(keyAnswerInWords(odin, { is: 'another' })).toBe('not the key odin.valhalla.com publishes today')
    expect(keyAnswerInWords(odin, { is: 'none published' })).toBe('odin.valhalla.com publishes no signing key')
    expect(keyAnswerInWords(odin, { is: 'asking' })).toBe('asking odin.valhalla.com…')
    expect(keyAnswerInWords(odin, { is: 'not reached' })).toBe('could not reach odin.valhalla.com, or it is not a Homebase identity')
    expect(keyAnswerInWords(odin, { is: 'no answer in time' })).toBe('odin.valhalla.com did not answer in time')
    expect(keyAnswerInWords('1.2', { is: 'not asked', reason: 'Not a domain name: 1.2' })).toBe('Not a domain name: 1.2')
    expect(
      keyAnswerInWords(odin, { is: 'not asked', reason: 'odin.valhalla.com answered 500 when asked for its signing key' }),
      'the identity is named once',
    ).toBe('odin.valhalla.com answered 500 when asked for its signing key')
    expect(keyAnswerInWords(odin, { is: 'too many to ask' })).toBe('not asked: this envelope names more than 20 identities')
    expect(keyAnswerInWords(odin, { is: 'not asked' })).toBe('could not ask odin.valhalla.com')
  })
})
