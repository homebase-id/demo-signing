import { beforeAll, describe, expect, it } from 'vitest'
import { contentFromBytes } from './build'
import { canonicalJson, canonicalJsonBytes, parseJson, type JsonObject } from './canonicalJson'
import { bytesClosureCovers, bytesToSign, checkIntact, checkKeysConfirmed } from './check'
import { isPublicKey, isSameKey, sha256, verify } from './es384'
import { readSignedEnvelope, writeSignedEnvelope } from './read'
import { EnvelopeRefused } from './refused'
import {
  base64,
  base64Url,
  fromBase64,
  hex,
  jwkOf,
  keysOfTheVectors,
  rawMember,
  signedEnvelopeText,
  testKey,
  utf8,
  vectorNames,
  vectorPaths,
  vectorText,
} from './testSupport'
import type { SignedEnvelope } from './types'

// The test vectors of Odin.Signatures in odin-core, the same files the C# library tests itself with, and
// checked for the same things.

interface Vector {
  description: string
  intact: boolean
  complete: boolean
  keysConfirmed?: boolean
}

const vector = (path: string): Vector => JSON.parse(vectorText(path))

// What each invalid vector is refused for: the one thing its description names, and nothing else
const reasons: Record<string, string> = {
  'changed-content-hash.json': 'The signature of odin.valhalla.com does not cover this envelope',
  'changed-signers-list.json': 'The signature of odin.valhalla.com does not cover this envelope',
  'changed-signers-list-shorter.json': 'The signature of odin.valhalla.com does not cover this envelope',
  'signer-outside-the-list.json': 'loki.valhalla.com has signed and is not on the Signers list',
  'signature-after-closure.json': 'The signature of thor.valhalla.com is dated more than 5 minutes after the first closure',
  'signature-added-after-closure.json':
    'The closure of notarius.odin.earth does not cover this envelope and what was signed before it',
  'unknown-version.json': 'Envelope has the version 3; the one known is 1',
  'unknown-signature-version.json': 'Signatures[0] has the version 3; the one known is 1',
  'no-version.json': 'Envelope has no Version',
  'unknown-algorithm.json': 'has the SignatureAlgorithm ES512; the one known is ES384',
  'unknown-hash-algorithm.json': 'has the DataHashAlgorithm SHA-512; the one known is SHA-256',
  'identity-signs-twice.json': 'odin.valhalla.com has signed twice',
  'nobody-signed.json': 'Nobody has signed the envelope',
  'changed-role.json': 'The signature of odin.valhalla.com does not verify',
  'signature-in-der.json': 'needs a raw Signature of 96 bytes',
  'key-on-another-curve.json': 'needs a public key on P-384',
  'decimal-in-additional-info.json': 'a number has to be whole',
  'null-member.json': 'is null; a member without a value is left out',
  'unknown-member.json': 'Envelope has the member Comment, which this version of the format does not know',
  'timestamp-is-a-number.json': 'Envelope.TimeStamp has to be a time in UTC to the second, written as text',
  'timestamp-with-a-fraction.json': 'Signatures[0].TimeStamp has to be a time in UTC to the second, written as text',
  'timestamp-with-an-offset.json': 'Signatures[0].TimeStamp has to be a time in UTC to the second, written as text',
  'identity-with-an-underscore.json': 'Signatures[0].Identity has to be an identity: a domain name in lower case',
  'key-with-padding.json': 'Signatures[0]: The signature of odin.valhalla.com needs a public key on P-384 as a base64url JWK',
  'key-in-the-standard-alphabet.json':
    'Signatures[0]: The signature of odin.valhalla.com needs a public key on P-384 as a base64url JWK',
  'key-holds-the-private-key.json':
    'Signatures[0]: The signature of odin.valhalla.com needs a public key on P-384 as a base64url JWK',
  'too-many-closures.json': 'NotariusPublicus holds 101 closures: an envelope carries at most 100 closures',
}

// A reader may refuse a document outright or read it and find it not intact: what it says either way
async function problemOf(json: string): Promise<{ problem: string | undefined; complete: boolean }> {
  try {
    const result = await checkIntact(await readSignedEnvelope(json))
    return { problem: result.problem, complete: result.complete }
  } catch (e) {
    if (e instanceof EnvelopeRefused) return { problem: e.message, complete: false }
    throw e
  }
}

const odinsKey = testKey('odin.valhalla.com').publicKeyJwkBase64Url

// The tree of a vector's signed envelope, to change one thing in, and the parts of the tree
const tree = (path: string) => parseJson(signedEnvelopeText(path)) as JsonObject
const envelopeOf = (t: JsonObject) => t.Envelope as JsonObject
const signatureOf = (t: JsonObject) => (t.Signatures as JsonObject[])[0]
const closuresOf = (t: JsonObject) => t.NotariusPublicus as JsonObject[]

// A signature of a tree: does it cover the tree's envelope, and is it the key's signature of its other members
async function isGoodSignature(t: JsonObject, keyText: string): Promise<boolean> {
  const { Signature: rawSignature, ...withoutSignature } = signatureOf(t)
  const covers = withoutSignature.DataHash === base64(await sha256(canonicalJsonBytes(envelopeOf(t))))
  return covers && (await verify(keyText, canonicalJsonBytes(withoutSignature), fromBase64(rawSignature as string)))
}

describe('the vector files', () => {
  it('are all picked up: 38 files', () => {
    expect(vectorPaths.filter((path) => !path.includes('/'))).toEqual(['canonical-json.json', 'keys.json', 'walkthrough.json'])
    expect(vectorNames('valid').length).toBe(8)
    expect(vectorNames('invalid').length).toBe(27)
    expect(vectorPaths.length).toBe(38)
  })

  it('have a reason to check for every invalid one', () => {
    expect(Object.keys(reasons).sort()).toEqual(vectorNames('invalid'))
  })

  it('give their signed envelope as its text stands in the file', () => {
    for (const path of vectorPaths.filter((p) => p.includes('/') || p === 'walkthrough.json'))
      expect(JSON.parse(signedEnvelopeText(path)), path).toEqual(JSON.parse(vectorText(path)).signedEnvelope)

    expect(signedEnvelopeText('valid/written-another-way.json')).toContain('"\\u0045\\u006e\\u0076\\u0065\\u006c\\u006f\\u0070\\u0065" :\t{')
  })
})

describe('a signed envelope that must verify does', () => {
  it.each(vectorNames('valid'))('%s', async (file) => {
    const expected = vector(`valid/${file}`)
    const signed = await readSignedEnvelope(signedEnvelopeText(`valid/${file}`))

    const intact = await checkIntact(signed)
    const keys = await checkKeysConfirmed(signed, keysOfTheVectors)

    expect(expected.intact, 'a vector under valid/ is intact').toBe(true)
    expect(intact.problem).toBeUndefined()
    expect(intact.intact).toBe(true)
    expect(intact.complete, 'complete').toBe(expected.complete)
    expect(keys.keysConfirmed, 'keys confirmed').toBe(expected.keysConfirmed)

    // Written again and read again it is the same
    const written = await writeSignedEnvelope(signed)
    const again = await readSignedEnvelope(written)
    expect((await checkIntact(again)).problem).toBeUndefined()
    expect(await writeSignedEnvelope(again)).toBe(written)
  })

  it('names the identity whose key is not confirmed', async () => {
    const signed = await readSignedEnvelope(signedEnvelopeText('valid/key-not-confirmed.json'))

    expect(await checkKeysConfirmed(signed, keysOfTheVectors)).toEqual({ keysConfirmed: false, notConfirmed: ['thor.valhalla.com'] })
  })

  it('reads the envelope written another way as the same envelope', async () => {
    const one = await readSignedEnvelope(signedEnvelopeText('valid/two-signers-closed.json'))
    const other = await readSignedEnvelope(signedEnvelopeText('valid/written-another-way.json'))

    expect(await writeSignedEnvelope(other)).toBe(await writeSignedEnvelope(one))
  })
})

describe('a signed envelope that must not verify does not', () => {
  it.each(vectorNames('invalid'))('%s', async (file) => {
    const expected = vector(`invalid/${file}`)
    expect(expected.intact, 'a vector under invalid/ is not intact').toBe(false)

    const { problem, complete } = await problemOf(signedEnvelopeText(`invalid/${file}`))

    expect(problem, expected.description).toContain(reasons[file])
    expect(complete).toBe(false)
  })

  // A vector whose key text is written another way is refused for that alone: written the one way the text
  // is odin's key, and the signature is that key's over the signature as the file has it
  it.each(['key-with-padding.json', 'key-in-the-standard-alphabet.json'])('%s is good but for that', async (file) => {
    const t = tree(`invalid/${file}`)
    const asWritten = signatureOf(t).PublicKeyJwkBase64Url as string
    const theOneWay = asWritten.replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_')

    expect(asWritten).not.toBe(theOneWay)
    expect(await isPublicKey(asWritten)).toBe(false)
    expect(isSameKey(theOneWay, odinsKey)).toBe(true)
    expect(await isGoodSignature(t, theOneWay)).toBe(true)
  })

  // Refused for its d alone: without the d the JWK is odin's public key
  it('key-holds-the-private-key.json is good but for that', async () => {
    const t = tree('invalid/key-holds-the-private-key.json')
    const asWritten = signatureOf(t).PublicKeyJwkBase64Url as string

    const jwk = parseJson(jwkOf(asWritten)) as JsonObject
    expect(Object.keys(jwk).sort()).toEqual(['crv', 'd', 'ext', 'key_ops', 'kty', 'x', 'y'])
    delete jwk.d
    const withoutD = base64Url(canonicalJsonBytes(jwk))

    expect(await isPublicKey(asWritten)).toBe(false)
    expect(isSameKey(withoutD, odinsKey)).toBe(true)
    expect(await isGoodSignature(t, withoutD)).toBe(true)
  })

  // Refused for that character alone: with a hyphen in its place the document is read, and the signature,
  // made over the name with the underscore, no longer verifies
  it('identity-with-an-underscore.json is good but for that', async () => {
    const t = tree('invalid/identity-with-an-underscore.json')
    const signature = signatureOf(t)
    expect(signature.Identity).toBe('odin_allfather.valhalla.com')
    expect(isSameKey(signature.PublicKeyJwkBase64Url as string, odinsKey)).toBe(true)
    expect(await isGoodSignature(t, odinsKey)).toBe(true)

    signature.Identity = 'odin-allfather.valhalla.com'
    const read = await readSignedEnvelope(canonicalJson(t))
    expect(read.Signatures[0].Identity).toBe('odin-allfather.valhalla.com')
    expect((await checkIntact(read)).problem).toBe('The signature of odin-allfather.valhalla.com does not verify')
  })

  // Refused for their number alone: without the last it is intact, with the hundred closures an envelope carries
  it('too-many-closures.json is good but for that', async () => {
    const t = tree('invalid/too-many-closures.json')
    expect(closuresOf(t).length).toBe(101)

    closuresOf(t).pop()
    const hundred = await readSignedEnvelope(canonicalJson(t))
    expect((await checkIntact(hundred)).problem).toBeUndefined()
    expect(hundred.NotariusPublicus.length).toBe(100)
    expect((await checkKeysConfirmed(hundred, keysOfTheVectors)).keysConfirmed).toBe(true)
  })
})

describe('the walkthrough', () => {
  const walkthrough = JSON.parse(vectorText('walkthrough.json'))
  let signed: SignedEnvelope

  beforeAll(async () => {
    signed = await readSignedEnvelope(signedEnvelopeText('walkthrough.json'))
  })

  it('has a signed envelope that is intact', async () => {
    expect((await checkIntact(signed)).problem).toBeUndefined()
  })

  it('gives the content hash: SHA-256 over the nonce followed by the bytes', async () => {
    const { name, bytesBase64, nonceBase64, contentHash, contentLength } = walkthrough.content
    const content = await contentFromBytes(name, fromBase64(bytesBase64), fromBase64(nonceBase64))

    expect(content.ContentHash).toBe(contentHash)
    expect(content.ContentLength).toBe(contentLength)
    expect(content).toEqual(signed.Envelope.Contents[0])
  })

  it('gives the canonical JSON of the envelope and the hash every signature carries', async () => {
    const { envelope, canonical, canonicalUtf8Hex, dataHash } = walkthrough.envelope
    const bytes = canonicalJsonBytes(signed.Envelope)

    expect(new TextDecoder().decode(bytes)).toBe(canonical)
    expect(hex(bytes)).toBe(canonicalUtf8Hex)
    expect(base64(await sha256(bytes))).toBe(dataHash)
    const asTheFileShowsIt = rawMember(rawMember(vectorText('walkthrough.json'), 'envelope'), 'envelope')
    expect(JSON.parse(asTheFileShowsIt)).toEqual(envelope)
    expect(canonicalJson(parseJson(asTheFileShowsIt)), 'the envelope as the file shows it gives the same canonical JSON').toBe(canonical)
    expect(signed.Signatures.map((s) => s.DataHash)).toEqual([dataHash, dataHash])
  })

  it('gives the bytes each signer signed, and the signature over them verifies', async () => {
    expect(walkthrough.signatures.length).toBe(2)
    for (const [i, step] of walkthrough.signatures.entries()) {
      expect(new TextDecoder().decode(bytesToSign(signed.Signatures[i]))).toBe(step.bytesToSign)
      expect(signed.Signatures[i].Signature).toBe(step.signature)
      expect(await verify(signed.Signatures[i].PublicKeyJwkBase64Url, utf8(step.bytesToSign), fromBase64(step.signature))).toBe(true)
    }
  })

  it('gives what the closure covers, the hash of that, and the bytes the notarius signed', async () => {
    const { covers, dataHash, bytesToSign: closureBytes, signature } = walkthrough.closure
    const closure = signed.NotariusPublicus[0]

    expect(new TextDecoder().decode(bytesClosureCovers(signed, 0))).toBe(covers)
    expect(base64(await sha256(utf8(covers)))).toBe(dataHash)
    expect(closure.DataHash).toBe(dataHash)
    expect(new TextDecoder().decode(bytesToSign(closure))).toBe(closureBytes)
    expect(await verify(closure.PublicKeyJwkBase64Url, utf8(closureBytes), fromBase64(signature))).toBe(true)

    // "covers" is the signed envelope with NotariusPublicus as an empty list
    const t = parseJson(signedEnvelopeText('walkthrough.json')) as JsonObject
    t.NotariusPublicus = []
    expect(canonicalJson(t)).toBe(covers)
  })
})
