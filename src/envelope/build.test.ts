import { describe, expect, it } from 'vitest'
import {
  addSignature,
  closeEnvelope,
  contentFromBytes,
  contentFromHash,
  contentMatches,
  createEnvelope,
  signEnvelope,
  withoutSignatureOf,
  type Signer,
} from './build'
import { canonicalJson, canonicalJsonBytes, parseJson, type JsonObject } from './canonicalJson'
import { bytesToSign, checkIntact, checkKeysConfirmed, type CurrentKeyOf } from './check'
import { sha256 } from './es384'
import { readSignedEnvelope, writeSignedEnvelope } from './read'
import { EnvelopeRefused } from './refused'
import {
  base64,
  closeByHand,
  closuresOf,
  fromBase64,
  jwkOf,
  keysOfTheVectors,
  signedEnvelopeText,
  signerOf,
  signerWithANewKey,
  testKey,
  treeOf,
  utf8,
  vectorText,
} from './testSupport'
import type { SignedEnvelope } from './types'

const odin = 'odin.valhalla.com'
const thor = 'thor.valhalla.com'
const loki = 'loki.valhalla.com'
const notarius = 'notarius.odin.earth'

const text = utf8('We agree to the sale of the boat.\n')

async function newEnvelope(signers?: string[], time?: Date): Promise<SignedEnvelope> {
  return createEnvelope({ type: 'document', contents: [await contentFromBytes('message.txt', text)], signers, time })
}

const keyOf =
  (...signers: Signer[]): CurrentKeyOf =>
  async (identity) =>
    signers.find((signer) => signer.identity === identity)?.publicKeyJwk

describe('an envelope built and signed with a Web Crypto key', () => {
  it('checks out: it is intact, and the key is confirmed', async () => {
    const signer = await signerWithANewKey('frodo.baggins.demo.rocks')

    const signed = await signEnvelope(await newEnvelope(), signer)
    const json = await writeSignedEnvelope(signed)
    const read = await readSignedEnvelope(json)

    expect(await checkIntact(read)).toEqual({ intact: true, complete: false })
    expect(await checkKeysConfirmed(read, keyOf(signer))).toEqual({ keysConfirmed: true, notConfirmed: [] })
    expect(read).toEqual(signed)

    // one content, the text, and one signature: what the sample app makes
    expect(read.Envelope.Version).toBe(1)
    expect(read.Envelope.Contents.length).toBe(1)
    expect(read.Envelope.Contents[0].ContentLength).toBe(text.length)
    expect(read.Signatures.length).toBe(1)
    expect(read.Signatures[0].Identity).toBe('frodo.baggins.demo.rocks')
    expect(fromBase64(read.Signatures[0].Signature).length).toBe(96)
    expect(jwkOf(read.Signatures[0].PublicKeyJwkBase64Url), 'the JWK is carried as it was given').toBe(signer.publicKeyJwk)
  })

  it('reads back the same from any formatting', async () => {
    const signer = await signerWithANewKey(odin)
    const signed = await signEnvelope(await newEnvelope(), signer)

    const pretty = JSON.stringify(signed, null, 2)

    expect(await writeSignedEnvelope(await readSignedEnvelope(pretty))).toBe(await writeSignedEnvelope(signed))
    expect((await checkIntact(await readSignedEnvelope(utf8(pretty)))).intact).toBe(true)
  })

  it('is not intact when one character of it is changed, whichever character', async () => {
    const signer = await signerWithANewKey(odin, { role: 'author' })
    const json = await writeSignedEnvelope(await signEnvelope(await newEnvelope(), signer))
    expect((await checkIntact(await readSignedEnvelope(json))).intact).toBe(true)

    const stillIntact: number[] = []
    for (let at = 0; at < json.length; at++) {
      const changed = json.slice(0, at) + (json[at] === 'A' ? 'B' : 'A') + json.slice(at + 1)
      try {
        if ((await checkIntact(await readSignedEnvelope(changed))).intact) stillIntact.push(at)
      } catch (e) {
        if (!(e instanceof EnvelopeRefused)) throw e
      }
    }

    expect(json.length).toBeGreaterThan(900)
    expect(stillIntact).toEqual([])
  })

  it('says what was changed: the envelope, or a signature', async () => {
    const signer = await signerWithANewKey(odin, { role: 'author' })
    const json = await writeSignedEnvelope(await signEnvelope(await newEnvelope(), signer))

    const changed = async (from: string, to: string) => {
      expect(json).toContain(from)
      return checkIntact(await readSignedEnvelope(json.replace(from, to)))
    }

    expect(await changed('message.txt', 'massage.txt')).toEqual({
      intact: false,
      complete: false,
      problem: 'The signature of odin.valhalla.com does not cover this envelope',
    })
    expect((await changed('"Role":"author"', '"Role":"auditor"')).problem).toBe('The signature of odin.valhalla.com does not verify')
    expect((await changed('"Identity":"odin.', '"Identity":"odun.')).problem).toBe('The signature of odun.valhalla.com does not verify')
  })

  it('is intact and its key not confirmed when it is signed with another key than the identity has', async () => {
    const withAnotherKey = await signerWithANewKey(odin)

    const signed = await signEnvelope(await newEnvelope(), withAnotherKey)

    expect((await checkIntact(signed)).intact).toBe(true)
    expect(await checkKeysConfirmed(signed, keysOfTheVectors)).toEqual({ keysConfirmed: false, notConfirmed: [odin] })
  })
})

describe('a content', () => {
  it('is hashed with a new nonce each time: the same bytes give another entry', async () => {
    const one = await contentFromBytes('message.txt', text)
    const other = await contentFromBytes('message.txt', text)

    expect(fromBase64(one.ContentNonce).length).toBe(32)
    expect(one.ContentNonce).not.toBe(other.ContentNonce)
    expect(one.ContentHash).not.toBe(other.ContentHash)

    const nonceThenBytes = new Uint8Array([...fromBase64(one.ContentNonce), ...text])
    expect(one).toEqual({
      Name: 'message.txt',
      ContentHash: base64(await sha256(nonceThenBytes)),
      ContentHashAlgorithm: 'SHA-256',
      ContentLength: text.length,
      ContentNonce: one.ContentNonce,
    })
  })

  it('is the same entry when the caller hashes as when the bytes are given', async () => {
    const nonce = new Uint8Array(32).fill(7)
    const fromBytes = await contentFromBytes('message.txt', text, nonce)

    const hash = await sha256(new Uint8Array([...nonce, ...text]))

    expect(contentFromHash('message.txt', hash, text.length, nonce)).toEqual(fromBytes)
  })

  it('may be empty', async () => {
    expect((await contentFromBytes('empty.txt', new Uint8Array(0))).ContentLength).toBe(0)
  })

  it('is refused with a hash or a nonce that is not 32 bytes, or a length that is none', async () => {
    const good = new Uint8Array(32)

    await expect(contentFromBytes('a', text, new Uint8Array(16))).rejects.toThrow('needs a ContentNonce of 32 bytes')
    expect(() => contentFromHash('a', new Uint8Array(48), 1, good)).toThrow('needs a ContentHash of 32 bytes')
    expect(() => contentFromHash('a', good, 1, new Uint8Array(31))).toThrow('needs a ContentNonce of 32 bytes')
    for (const length of [-1, 1.5, NaN, 2 ** 53]) expect(() => contentFromHash('a', good, length, good)).toThrow('not a length')
  })
})

// SPEC.md, "To check a stream of bytes against an entry": the hash over the nonce then the bytes, and the count
describe('checking bytes against a content', () => {
  const walkthrough = JSON.parse(vectorText('walkthrough.json'))
  const bytes = fromBase64(walkthrough.content.bytesBase64)
  const content = async () => (await readSignedEnvelope(signedEnvelopeText('walkthrough.json'))).Envelope.Contents[0]

  it('says yes for exactly the bytes the entry stands for', async () => {
    expect(await contentMatches(await content(), bytes)).toBe(true)
    expect(await contentMatches(await contentFromBytes('message.txt', text), text)).toBe(true)
    expect(await contentMatches(await contentFromBytes('empty.txt', new Uint8Array(0)), new Uint8Array(0))).toBe(true)
  })

  it('says no when one byte is changed, wherever it is', async () => {
    const entry = await content()

    for (let at = 0; at < bytes.length; at++) {
      const changed = bytes.slice()
      changed[at] ^= 1
      expect(await contentMatches(entry, changed), `byte ${at}`).toBe(false)
    }
  })

  it('says no for bytes of another length', async () => {
    const entry = await content()

    expect(await contentMatches(entry, bytes.slice(0, -1))).toBe(false)
    expect(await contentMatches(entry, new Uint8Array([...bytes, 0x0a]))).toBe(false)
    expect(await contentMatches(entry, new Uint8Array(0))).toBe(false)
  })

  it('says no when the entry states another length than the bytes have, though the hash is theirs', async () => {
    const entry = await content()
    expect(entry.ContentLength).toBe(walkthrough.content.contentLength)

    for (const length of [entry.ContentLength + 1, entry.ContentLength - 1, 0, -1])
      expect(await contentMatches({ ...entry, ContentLength: length }, bytes), `${length}`).toBe(false)
  })

  it('says no when the nonce or the hash is another', async () => {
    const entry = await content()
    const another = await contentFromBytes(entry.Name, bytes)

    expect(await contentMatches({ ...entry, ContentNonce: another.ContentNonce }, bytes)).toBe(false)
    expect(await contentMatches({ ...entry, ContentHash: another.ContentHash }, bytes)).toBe(false)
  })

  it('says no for an entry the format does not allow', async () => {
    const entry = await content()
    const hashOfBytesAlone = base64(await sha256(bytes))
    const notAllowed = [
      { ...entry, ContentHashAlgorithm: 'SHA-1' },
      { ...entry, ContentNonce: base64(new Uint8Array(16)) },
      { ...entry, ContentNonce: '', ContentHash: hashOfBytesAlone },
      { ...entry, ContentHash: entry.ContentHash.replace(/=+$/, '') },
      { ...entry, ContentHash: base64(fromBase64(entry.ContentHash).slice(0, 31)) },
      { ...entry, ContentNonce: undefined },
      // what the C# library's check of an entry requires, member by member
      { ...entry, Name: undefined },
      { ...entry, Name: 7 },
      { ...entry, ContentHashAlgorithm: undefined },
      { ...entry, ContentHash: undefined },
      { ...entry, ContentLength: undefined },
      { ...entry, ContentLength: String(entry.ContentLength) },
      { ...entry, Comment: 'a member the format does not know' },
      [entry],
      undefined,
    ]
    expect(await contentMatches({ ...entry, Name: '' }, bytes), 'a name may be empty: it has to be there').toBe(true)

    for (const changed of notAllowed) expect(await contentMatches(changed as never, bytes), JSON.stringify(changed)).toBe(false)
  })
})

describe('a new envelope', () => {
  it('has the members it was given and leaves out those it was not', async () => {
    const content = await contentFromBytes('message.txt', text)

    const plain = createEnvelope({ type: 'document', contents: [content], time: new Date('2026-12-26T14:16:54.987Z') })
    const full = createEnvelope({
      type: 'contract',
      subType: 'sale',
      contents: [content, content],
      signers: [odin, thor],
      additionalInfo: { title: 'Sale of a boat', pages: 1, final: true, witnesses: ['Huginn', 'Muninn'] },
    })

    expect(plain).toEqual({
      Envelope: { Version: 1, EnvelopeType: 'document', TimeStamp: '2026-12-26T14:16:54Z', Contents: [content] },
      Signatures: [],
      NotariusPublicus: [],
    })
    expect(Object.keys(full.Envelope)).toEqual([
      'Version',
      'EnvelopeType',
      'EnvelopeSubType',
      'TimeStamp',
      'Contents',
      'Signers',
      'AdditionalInfo',
    ])
    expect(full.Envelope.Signers).toEqual([odin, thor])
    expect(Math.abs(Date.parse(full.Envelope.TimeStamp) - Date.now())).toBeLessThan(5000)
  })

  it('is refused when the format does not allow it', async () => {
    const content = await contentFromBytes('message.txt', text)
    const make = (parts: object) => () => createEnvelope({ type: 'document', contents: [content], ...parts })

    expect(make({ contents: [] })).toThrow('The envelope has no Contents; it needs at least one')
    expect(make({ signers: [] })).toThrow('The Signers list is empty')
    expect(make({ signers: [odin, odin] })).toThrow('The Signers list names an identity twice')
    expect(make({ signers: ['Odin.valhalla.com'] })).toThrow('Envelope.Signers[0] has to be an identity')
    expect(make({ additionalInfo: { price: 1500.5 } })).toThrow('a number has to be whole')
    expect(make({ additionalInfo: { currency: null } })).toThrow('left out')
    expect(make({ additionalInfo: { when: new Date() } })).toThrow(EnvelopeRefused)
    expect(make({ type: 7 })).toThrow('Envelope.EnvelopeType has to be text')
    expect(make({ contents: [{ ...content, Comment: 'hello' }] })).toThrow('which this version of the format does not know')
    expect(make({ contents: [{ ...content, ContentHashAlgorithm: 'SHA-1' }] })).toThrow('the one known is SHA-256')
    expect(make({ time: new Date(NaN) })).toThrow('outside the years 0001 to 9999')
  })

  it('is not intact and its keys are not confirmed while nobody has signed it', async () => {
    const unsigned = await newEnvelope()

    expect(await checkIntact(unsigned)).toEqual({ intact: false, complete: false, problem: 'Nobody has signed the envelope' })
    expect(await checkKeysConfirmed(unsigned, keysOfTheVectors)).toEqual({ keysConfirmed: false, notConfirmed: [] })
  })
})

describe('signing', () => {
  it('covers the envelope, and the signature its own members', async () => {
    const unsigned = await newEnvelope()

    const signed = await signEnvelope(unsigned, await signerOf(odin, { role: 'seller', time: new Date('2026-12-26T14:17:02.500Z') }))

    const { Signature: rawSignature, ...members } = signed.Signatures[0]
    expect(members).toEqual({
      Version: 1,
      DataHash: base64(await sha256(canonicalJsonBytes(unsigned.Envelope))),
      DataHashAlgorithm: 'SHA-256',
      Identity: odin,
      PublicKeyJwkBase64Url: testKey(odin).publicKeyJwkBase64Url,
      TimeStamp: '2026-12-26T14:17:02Z',
      SignatureAlgorithm: 'ES384',
      Role: 'seller',
    })
    expect(fromBase64(rawSignature).length).toBe(96)
    expect(unsigned.Signatures, 'the envelope given is left as it is').toEqual([])
    expect(await checkKeysConfirmed(signed, keysOfTheVectors)).toEqual({ keysConfirmed: true, notConfirmed: [] })
  })

  it('hands the bytes to sign to the function, and nothing of a key', async () => {
    const signer = await signerOf(odin)
    const seen: Uint8Array[] = []

    const signed = await signEnvelope(await newEnvelope(), {
      ...signer,
      sign: (bytes) => {
        seen.push(bytes)
        return signer.sign(bytes)
      },
    })

    expect(seen.length).toBe(1)
    const bytesSigned = parseJson(seen[0]) as JsonObject
    expect(bytesSigned.Signature).toBeUndefined()
    expect({ ...bytesSigned, Signature: signed.Signatures[0].Signature }).toEqual(signed.Signatures[0])
  })

  it('leaves the Role out when there is none, and now is the time when none is given', async () => {
    const signed = await signEnvelope(await newEnvelope(), await signerOf(odin))

    expect('Role' in signed.Signatures[0]).toBe(false)
    expect(Math.abs(Date.parse(signed.Signatures[0].TimeStamp) - Date.now())).toBeLessThan(5000)
  })

  it('is complete when all on the Signers list have signed', async () => {
    const one = await signEnvelope(await newEnvelope([odin, thor]), await signerOf(odin))
    const both = await signEnvelope(one, await signerOf(thor))

    expect(await checkIntact(one)).toEqual({ intact: true, complete: false })
    expect(await checkIntact(both)).toEqual({ intact: true, complete: true })
    expect(await checkKeysConfirmed(both, keysOfTheVectors)).toEqual({ keysConfirmed: true, notConfirmed: [] })
  })

  it('puts the signatures in order: by time, then by identity', async () => {
    const at = (seconds: number) => new Date(Date.UTC(2026, 11, 26, 14, 17, seconds))
    let signed = await newEnvelope()

    signed = await signEnvelope(signed, await signerOf(thor, { time: at(30) }))
    signed = await signEnvelope(signed, await signerOf(odin, { time: at(30) }))
    signed = await signEnvelope(signed, await signerOf(loki, { time: at(10) }))

    expect(signed.Signatures.map((s) => s.Identity)).toEqual([loki, odin, thor])
    expect((await checkIntact(signed)).intact).toBe(true)
  })

  it('is refused for an identity that has signed already', async () => {
    const signed = await signEnvelope(await newEnvelope(), await signerOf(odin))

    await expect(signEnvelope(signed, await signerOf(odin, { role: 'witness' }))).rejects.toThrow(
      'odin.valhalla.com has already signed: an identity signs once',
    )
  })

  it('is refused for an identity that is not on the Signers list', async () => {
    await expect(signEnvelope(await newEnvelope([odin, thor]), await signerOf(loki))).rejects.toThrow(
      'loki.valhalla.com is not on the Signers list',
    )
  })

  it('is refused after the first closure', async () => {
    const closed = await readSignedEnvelope(signedEnvelopeText('valid/one-of-two-signed.json'))
    const closedByHand = await closeByHand(closed, notarius, '2026-12-26T14:20:00Z')
    expect((await checkIntact(closedByHand)).intact).toBe(true)

    await expect(signEnvelope(closedByHand, await signerOf(thor))).rejects.toThrow(
      'The envelope is closed: after the first closure nobody else signs',
    )
  })

  it('is refused for a name that is no identity', async () => {
    for (const identity of ['Odin.valhalla.com', 'odin', 'odin_allfather.valhalla.com', ''])
      await expect(signEnvelope(await newEnvelope(), { ...(await signerOf(odin)), identity })).rejects.toThrow(
        'A signature needs an identity',
      )
  })

  it('is refused with a key that is not a public key on P-384', async () => {
    const signer = await signerOf(odin)
    const p256 = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])
    const notKeys = [
      JSON.stringify(testKey(odin).privateKeyJwk),
      JSON.stringify(await crypto.subtle.exportKey('jwk', p256.publicKey)),
      testKey(odin).publicKeyJwkBase64Url,
      'not a key',
    ]

    for (const publicKeyJwk of notKeys) {
      let asked = false
      const sign = (bytes: Uint8Array) => {
        asked = true
        return signer.sign(bytes)
      }

      await expect(signEnvelope(await newEnvelope(), { ...signer, publicKeyJwk, sign })).rejects.toThrow(
        'The signature of odin.valhalla.com needs a public key on P-384 as a base64url JWK',
      )
      expect(asked, 'nothing is signed for a key that is refused').toBe(false)
    }
  })

  it('is refused when what the function gives is not the signature of the key', async () => {
    const signer = await signerOf(odin)
    const another = await signerOf(thor)
    const der = new Uint8Array([0x30, 0x06, 0x02, 0x01, 0x01, 0x02, 0x01, 0x01])

    for (const sign of [another.sign, async () => der, async () => new Uint8Array(96), async () => new Uint8Array(0)])
      await expect(signEnvelope(await newEnvelope(), { ...signer, sign })).rejects.toThrow(
        "Not the signature of odin.valhalla.com's key over the bytes to sign",
      )
  })

  it('is refused for an envelope the format does not allow', async () => {
    const unsigned = await newEnvelope()
    const changed = { ...unsigned, Envelope: { ...unsigned.Envelope, Version: 3 } } as unknown as SignedEnvelope

    await expect(signEnvelope(changed, await signerOf(odin))).rejects.toThrow('Envelope has the version 3; the one known is 1')
    await expect(writeSignedEnvelope(changed)).rejects.toThrow('Envelope has the version 3; the one known is 1')
    await expect(checkKeysConfirmed(changed, keysOfTheVectors)).rejects.toThrow('Envelope has the version 3; the one known is 1')
    expect((await checkIntact(changed)).problem).toBe('Envelope has the version 3; the one known is 1')
  })
})

describe('keys confirmed', () => {
  it('asks for every signature and every closure, by its identity', async () => {
    const closedTwice = await readSignedEnvelope(signedEnvelopeText('valid/closed-twice.json'))
    const asked: string[] = []

    const result = await checkKeysConfirmed(closedTwice, async (identity) => {
      asked.push(identity)
      return keysOfTheVectors(identity)
    })

    expect(asked).toEqual([odin, thor, notarius, 'notarius.asgard.earth'])
    expect(result).toEqual({ keysConfirmed: true, notConfirmed: [] })
  })

  it('asks an identity once, however many times it has signed or closed, in the order they first appear', async () => {
    const tree = treeOf('invalid/too-many-closures.json')
    closuresOf(tree).pop()
    const hundredClosures = await readSignedEnvelope(canonicalJson(tree))
    const closedBy = hundredClosures.NotariusPublicus.map((closure) => closure.Identity)
    const counted = (answer: CurrentKeyOf) => {
      const asked: string[] = []
      const counting: CurrentKeyOf = (identity) => {
        asked.push(identity)
        return answer(identity)
      }
      return { asked, counting }
    }

    const all = counted(keysOfTheVectors)
    expect(await checkKeysConfirmed(hundredClosures, all.counting)).toEqual({ keysConfirmed: true, notConfirmed: [] })
    expect(all.asked).toEqual([odin, ...new Set(closedBy)])
    expect(all.asked.length, 'three identities for one signature and a hundred closures').toBe(3)

    // The answer stands for every closure of that identity: each is named, as before
    const none = counted(async (identity) => (identity === notarius ? undefined : keysOfTheVectors(identity)))
    const result = await checkKeysConfirmed(hundredClosures, none.counting)
    expect(result.keysConfirmed).toBe(false)
    expect(result.notConfirmed).toEqual(closedBy.filter((identity) => identity === notarius))
    expect(result.notConfirmed.length).toBeGreaterThan(1)
    expect(none.asked).toEqual(all.asked)
  })

  it('is no for an identity that has no key, another key, or an answer that is no key', async () => {
    const signed = await readSignedEnvelope(signedEnvelopeText('valid/two-signers-closed.json'))
    const answers: [string, CurrentKeyOf][] = [
      ['no key', async (identity) => (identity === thor ? undefined : keysOfTheVectors(identity))],
      ['the key of another', async (identity) => keysOfTheVectors(identity === thor ? loki : identity)],
      ['not a key', async (identity) => (identity === thor ? 'not a key' : keysOfTheVectors(identity))],
      ['the key text, not the JWK', async (identity) => (identity === thor ? testKey(thor).publicKeyJwkBase64Url : keysOfTheVectors(identity))],
    ]

    for (const [what, currentKeyOf] of answers)
      expect(await checkKeysConfirmed(signed, currentKeyOf), what).toEqual({ keysConfirmed: false, notConfirmed: [thor] })

    expect(await checkKeysConfirmed(signed, async () => undefined)).toEqual({ keysConfirmed: false, notConfirmed: [odin, thor, notarius] })
  })

  it('is yes for the same key written another way, as a browser exports it', async () => {
    const signed = await readSignedEnvelope(signedEnvelopeText('valid/one-signer.json'))
    const { x, y } = testKey(odin).privateKeyJwk

    const result = await checkKeysConfirmed(signed, async () => JSON.stringify({ crv: 'P-384', ext: true, key_ops: ['verify'], kty: 'EC', x, y }))

    expect(result.keysConfirmed).toBe(true)
  })

  it('says nothing about intact: a changed envelope whose keys are the identities’ has its keys confirmed', async () => {
    const changed = await readSignedEnvelope(signedEnvelopeText('invalid/changed-content-hash.json'))

    expect((await checkIntact(changed)).intact).toBe(false)
    expect((await checkKeysConfirmed(changed, keysOfTheVectors)).keysConfirmed).toBe(true)
  })
})

//
// A signature that was made elsewhere
//

describe('a signature that is added', () => {
  const envelope = () => newEnvelope([odin, thor])
  const signatureOver = async (signed: SignedEnvelope, who: string) =>
    (await signEnvelope(signed, await signerOf(who))).Signatures.find((signature) => signature.Identity === who)!

  it('makes the envelope what it is when both sign it one after the other, and leaves the one given as it is', async () => {
    const byOdin = await signEnvelope(await envelope(), await signerOf(odin))
    const thors = await signatureOver(await readSignedEnvelope(JSON.stringify({ ...byOdin, Signatures: [] })), thor)

    const both = await addSignature(byOdin, thors)

    expect(both.Signatures.map((signature) => signature.Identity)).toEqual([odin, thor])
    expect(await checkIntact(both)).toEqual({ intact: true, complete: true })
    expect(byOdin.Signatures.length).toBe(1)
  })

  it.each([
    ['is over another envelope', async () => signatureOver(await newEnvelope([odin, thor], new Date(0)), thor), 'does not cover this envelope'],
    ['does not verify', async (signed: SignedEnvelope) => ({ ...(await signatureOver(signed, thor)), Role: 'witness' }), 'does not verify'],
    ['is of somebody who signed already', async (signed: SignedEnvelope) => signatureOver({ ...signed, Signatures: [] }, odin), 'has signed twice'],
    ['is no signature', async () => ({ Identity: thor }) as never, 'has no Version'],
  ])('is refused when it %s', async (_, make, why) => {
    const signed = await signEnvelope(await envelope(), await signerOf(odin))

    await expect(addSignature(signed, await make(signed))).rejects.toThrow(why)
  })

  it('is refused when its signer is not on the list', async () => {
    const signed = await signEnvelope(await envelope(), await signerOf(odin))
    // The format's own code does not make it, so it is made by hand: over this envelope, and it verifies
    const unsigned = { ...signed.Signatures[0], Identity: loki, PublicKeyJwkBase64Url: testKey(loki).publicKeyJwkBase64Url }
    const lokis = { ...unsigned, Signature: base64(await (await signerOf(loki)).sign(bytesToSign(unsigned))) }

    await expect(addSignature(signed, lokis)).rejects.toThrow('loki.valhalla.com has signed and is not on the Signers list')
  })
})

//
// Closing, by the format's own vectors
//

describe('a closure', () => {
  const signedBy = async (...who: string[]) => {
    let signed = await newEnvelope([odin, thor])
    for (const name of who) signed = await signEnvelope(signed, await signerOf(name))
    return signed
  }

  // The signature itself differs each time: what it is over does not
  it.each([
    ['walkthrough.json', 1],
    ['valid/two-signers-closed.json', 1],
    ['valid/signed-within-the-tolerance.json', 1],
    ['valid/closed-twice.json', 1],
    ['valid/closed-twice.json', 2],
  ])('is what %s has for its closure number %i, but for the signature itself', async (file, count) => {
    const vector = await readSignedEnvelope(signedEnvelopeText(file))
    const theirs = vector.NotariusPublicus[count - 1]
    const before = { ...vector, NotariusPublicus: vector.NotariusPublicus.slice(0, count - 1) }
    const seen: string[] = []
    const signer = await signerOf(theirs.Identity, { time: new Date(theirs.TimeStamp), role: theirs.Role })

    const closed = await closeEnvelope(before, { ...signer, sign: (bytes) => (seen.push(new TextDecoder().decode(bytes)), signer.sign(bytes)) }, keysOfTheVectors)

    expect(seen).toEqual([new TextDecoder().decode(bytesToSign(theirs))])
    expect(closed.NotariusPublicus).toEqual([...before.NotariusPublicus, { ...theirs, Signature: expect.any(String) }])
    expect((await checkIntact(closed)).problem).toBeUndefined()
    expect(before.NotariusPublicus, 'the one given is left as it is').toHaveLength(count - 1)
    expect(await readSignedEnvelope(await writeSignedEnvelope(closed))).toEqual(closed)
  })

  it('is made of an envelope that not everybody has signed too: that is the format, and it is not complete', async () => {
    const closed = await closeEnvelope(await signedBy(odin), await signerOf(notarius), keysOfTheVectors)

    expect(await checkIntact(closed)).toEqual({ intact: true, complete: false })
  })

  it.each<[string, () => Promise<SignedEnvelope>, CurrentKeyOf, string]>([
    ['nobody has signed', () => signedBy(), keysOfTheVectors, 'Nobody has signed the envelope'],
    ['a signature does not hold', async () => readSignedEnvelope(signedEnvelopeText('invalid/changed-role.json')), keysOfTheVectors, 'does not verify'],
    ['a key is not that of its signer', () => signedBy(odin, thor), async (who) => (who === thor ? undefined : keysOfTheVectors(who)), 'Not the signing key of thor.valhalla.com'],
    ['a signature is dated too long after it', async () => ({ ...(await readSignedEnvelope(signedEnvelopeText('invalid/signature-after-closure.json'))), NotariusPublicus: [] }), keysOfTheVectors, 'more than 5 minutes after the first closure'],
  ])('is not made when %s', async (_, make, currentKeyOf, why) => {
    const signer = await signerOf(notarius, { time: new Date('2026-12-26T14:20:00Z') })

    await expect(closeEnvelope(await make(), signer, currentKeyOf)).rejects.toThrow(why)
  })

  it('is not made with a key that it does not name, or when there are a hundred', async () => {
    const [one, other] = [await signerOf(notarius), await signerWithANewKey(notarius)]
    await expect(closeEnvelope(await signedBy(odin), { ...one, sign: other.sign }, keysOfTheVectors)).rejects.toThrow("Not the signature of notarius.odin.earth's key")

    const tree = treeOf('invalid/too-many-closures.json')
    closuresOf(tree).pop()
    await expect(closeEnvelope(await readSignedEnvelope(canonicalJson(tree)), one, keysOfTheVectors)).rejects.toThrow('The envelope carries 100 closures')
  })

  it('is over a signature that is taken out before it, and not after it', async () => {
    const both = await signedBy(odin, thor)

    const without = withoutSignatureOf(both, thor)
    expect(without.Signatures.map((one) => one.Identity)).toEqual([odin])
    expect(both.Signatures).toHaveLength(2)
    expect(await checkIntact(await signEnvelope(without, await signerOf(thor))), 'who took it out can sign again').toEqual({ intact: true, complete: true })
    expect(withoutSignatureOf(without, thor), 'there is none any more').toEqual(without)

    const closed = await closeEnvelope(both, await signerOf(notarius), keysOfTheVectors)
    expect(() => withoutSignatureOf(closed, thor)).toThrow('The envelope is closed: no signature is taken out of it')
  })
})

//
// The clock tolerance: a signature dated up to five minutes after the first closure is accepted
//

describe('the clock tolerance', () => {
  const closedAt = Date.UTC(2026, 11, 26, 14, 20, 0)
  const iso = (milliseconds: number) => new Date(milliseconds).toISOString().slice(0, 19) + 'Z'

  const signedThenClosed = async (secondsAfterTheClosure: number) => {
    const signedAt = new Date(closedAt + secondsAfterTheClosure * 1000)
    const signed = await signEnvelope(await newEnvelope(undefined, new Date(closedAt - 60000)), await signerOf(odin, { time: signedAt }))
    return closeByHand(signed, notarius, iso(closedAt))
  }

  it.each([
    [-1, true],
    [0, true],
    [1, true],
    [299, true],
    [300, true], // exactly five minutes
    [301, false], // one second more
    [3600, false],
  ])('a signature dated %i seconds after the first closure: intact %s', async (secondsAfterTheClosure, accepted) => {
    const result = await checkIntact(await signedThenClosed(secondsAfterTheClosure))

    expect(result.intact).toBe(accepted)
    expect(result.problem).toBe(
      accepted ? undefined : 'The signature of odin.valhalla.com is dated more than 5 minutes after the first closure',
    )
  })

  it('is measured from the first closure, not a later one', async () => {
    const withinOfTheFirst = await closeByHand(await signedThenClosed(200), 'notarius.asgard.earth', iso(closedAt - 3600000))
    const withinOfTheSecondOnly = await closeByHand(await signedThenClosed(301), 'notarius.asgard.earth', iso(closedAt + 60000))

    expect((await checkIntact(withinOfTheFirst)).problem).toBeUndefined()
    expect((await checkIntact(withinOfTheSecondOnly)).intact).toBe(false)
  })
})
