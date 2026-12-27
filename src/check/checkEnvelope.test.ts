import { describe, expect, it } from 'vitest'
import { canonicalJson, parseJson, type CurrentKeyOf, type JsonObject } from '../envelope'
import { keysOfTheVectors, signedEnvelopeText, signerWithANewKey } from '../envelope/testSupport'
import { envelopeAsJson, signText } from '../sign/signText'
import { checkEnvelope, keyAnswerInWords } from './checkEnvelope'

const odin = 'odin.valhalla.com'
const thor = 'thor.valhalla.com'
const notarius = 'notarius.odin.earth'

const twoSignersClosed = signedEnvelopeText('valid/two-signers-closed.json')

describe('checking a pasted envelope', () => {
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
    const shown = envelopeAsJson(await signText('Hello', 'frodo.dotyou.cloud', key))

    const result = await checkEnvelope(shown, async () => key.publicKeyJwk)

    expect(result).toMatchObject({
      read: true,
      intact: true,
      contents: [{ name: 'text', length: 5 }],
      signatures: [{ identity: 'frodo.dotyou.cloud', key: { is: 'published' } }],
      closures: [],
    })
    expect('complete' in result, 'no Signers list, so nothing to say about complete').toBe(false)
    expect('role' in (result.read ? result.signatures[0] : {})).toBe(false)
  })

  it('says not complete while somebody on the Signers list has not signed', async () => {
    expect(await checkEnvelope(signedEnvelopeText('valid/one-of-two-signed.json'), keysOfTheVectors)).toMatchObject({
      intact: true,
      complete: false,
    })
  })

  it('says a changed envelope is not intact, and why', async () => {
    const key = await signerWithANewKey(odin)
    const shown = envelopeAsJson(await signText('Hello', odin, key))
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

  it('says so, with the reason, when an identity could not be asked, and still shows the rest', async () => {
    const published: CurrentKeyOf = async (identity) => {
      if (identity === notarius) throw new Error('Network Error')
      if (identity === thor) throw 'timeout'
      return keysOfTheVectors(identity)
    }

    expect(await checkEnvelope(twoSignersClosed, published)).toMatchObject({
      intact: true,
      signatures: [{ key: { is: 'published' } }, { identity: thor, key: { is: 'not asked', reason: 'timeout' } }],
      closures: [{ identity: notarius, key: { is: 'not asked', reason: 'Network Error' } }],
    })
  })

  it('asks each identity once, however many times it has signed or closed', async () => {
    const tree = parseJson(signedEnvelopeText('invalid/too-many-closures.json')) as JsonObject
    ;(tree.NotariusPublicus as JsonObject[]).pop()
    const asked: string[] = []

    const result = await checkEnvelope(canonicalJson(tree), async (identity) => {
      asked.push(identity)
      return keysOfTheVectors(identity)
    })

    expect(result.read && result.closures.length).toBe(100)
    expect(result.read && result.closures.every((closure) => closure.key.is === 'published')).toBe(true)
    expect(asked.sort(), 'three identities for one signature and a hundred closures').toEqual(['notarius.asgard.earth', notarius, odin])
  })

  it('asks nobody about an envelope it could not read', async () => {
    let asked = 0

    await checkEnvelope(signedEnvelopeText('invalid/too-many-closures.json'), async () => {
      asked++
      return undefined
    })

    expect(asked).toBe(0)
  })

  it('puts each answer about a key in words', () => {
    expect(keyAnswerInWords(odin, { is: 'published' })).toBe('the key matches the one odin.valhalla.com publishes')
    expect(keyAnswerInWords(odin, { is: 'another' })).toBe('not the key odin.valhalla.com publishes today')
    expect(keyAnswerInWords(odin, { is: 'none published' })).toBe('odin.valhalla.com publishes no signing key')
    expect(keyAnswerInWords(odin, { is: 'not asked', reason: 'Network Error' })).toBe('could not ask odin.valhalla.com: Network Error')
  })
})
