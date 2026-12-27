import { describe, expect, it } from 'vitest'
import { canonicalJson, canonicalJsonBytes, parseJson, type JsonObject, type JsonValue } from './canonicalJson'
import { checkIntact } from './check'
import { isPublicKey, isSameKey, verify } from './es384'
import { isIdentity } from './identity'
import { readSignedEnvelope } from './read'
import { EnvelopeRefused } from './refused'
import { base64, base64Url, fromBase64, jwkOf, signedEnvelopeText, signerOf, testKey, utf8 } from './testSupport'
import { readTime, writeTime } from './time'

// The rules of the format one by one, as the C# library's tests have them: what a reader refuses, the name
// of an identity, the spelling of a time and the text of a key.

// A document that is good, signed by two and closed, as a tree to change one thing in
const tree = () => parseJson(signedEnvelopeText('valid/two-signers-closed.json')) as JsonObject
const envelopeOf = (t: JsonObject) => t.Envelope as JsonObject
const contentOf = (t: JsonObject) => (envelopeOf(t).Contents as JsonObject[])[0]
const signatureOf = (t: JsonObject) => (t.Signatures as JsonObject[])[0]
const closureOf = (t: JsonObject) => (t.NotariusPublicus as JsonObject[])[0]

const refusal = async (t: JsonValue): Promise<string> => {
  try {
    await readSignedEnvelope(canonicalJson(t))
  } catch (e) {
    if (e instanceof EnvelopeRefused) return e.message
    throw e
  }
  return 'read'
}

describe('a reader', () => {
  it('takes the document these tests change', async () => {
    expect(await refusal(tree())).toBe('read')
  })

  // The same 32 bytes written another way: the last character before the padding carries two bits no byte uses
  const withStrayBits = (text: string) => {
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
    const last = text.length - 2
    const changed = text.slice(0, last) + alphabet[alphabet.indexOf(text[last]) | 1] + '='
    expect(changed).not.toBe(text)
    expect(fromBase64(changed)).toEqual(fromBase64(text))
    return changed
  }

  const refusals: [string, (t: JsonObject) => void, string?][] = [
    ['no envelope version', (t) => delete envelopeOf(t).Version, 'Envelope has no Version'],
    ['envelope version 0', (t) => (envelopeOf(t).Version = 0)],
    ['envelope version 3', (t) => (envelopeOf(t).Version = 3)],
    ['envelope version as text', (t) => (envelopeOf(t).Version = '1')],
    ['no signature version', (t) => delete signatureOf(t).Version, 'Signatures[0] has no Version'],
    ['signature version 3', (t) => (signatureOf(t).Version = 3)],
    ['no closure version', (t) => delete closureOf(t).Version, 'NotariusPublicus[0] has no Version'],
    ['closure version 3', (t) => (closureOf(t).Version = 3)],
    ['unknown signature algorithm', (t) => (signatureOf(t).SignatureAlgorithm = 'ES512')],
    ['unknown closure algorithm', (t) => (closureOf(t).SignatureAlgorithm = 'ML-DSA-65')],
    ['unknown data hash algorithm', (t) => (signatureOf(t).DataHashAlgorithm = 'SHA-512')],
    ['unknown content hash algorithm', (t) => (contentOf(t).ContentHashAlgorithm = 'SHA-1')],
    ['unknown member in the envelope', (t) => (envelopeOf(t).Comment = 'hello')],
    ['unknown member in a signature', (t) => (signatureOf(t).Comment = 'hello')],
    ['unknown member in a content', (t) => (contentOf(t).Comment = 'hello')],
    ['unknown member beside the envelope', (t) => (t.Comment = 'hello')],
    ['no envelope', (t) => delete t.Envelope, 'The signed envelope has no Envelope'],
    ['no contents', (t) => delete envelopeOf(t).Contents],
    ['empty contents', (t) => (envelopeOf(t).Contents = []), 'The envelope has no Contents; it needs at least one'],
    ['no content name', (t) => delete contentOf(t).Name],
    ['a content length below zero', (t) => (contentOf(t).ContentLength = -1)],
    ['a content length as text', (t) => (contentOf(t).ContentLength = '34')],
    ['no envelope type', (t) => delete envelopeOf(t).EnvelopeType],
    ['no time', (t) => delete envelopeOf(t).TimeStamp],
    ['no signature time', (t) => delete signatureOf(t).TimeStamp],
    ['time as a number', (t) => (envelopeOf(t).TimeStamp = 1798294614000)],
    ['signature time with a fraction', (t) => (signatureOf(t).TimeStamp = '2026-12-26T14:16:54.000Z')],
    ['closure time with an offset', (t) => (closureOf(t).TimeStamp = '2026-12-26T14:16:54+00:00')],
    ['no signature', (t) => delete signatureOf(t).Signature],
    ['no identity', (t) => delete signatureOf(t).Identity],
    ['no public key', (t) => delete signatureOf(t).PublicKeyJwkBase64Url],
    ['identity not in lower case', (t) => (signatureOf(t).Identity = 'Odin.Valhalla.com')],
    ['identity that is no domain name', (t) => (signatureOf(t).Identity = 'odin')],
    ['signer not in lower case', (t) => (envelopeOf(t).Signers = ['ODIN.valhalla.com'])],
    ['signers not a list', (t) => (envelopeOf(t).Signers = 'odin.valhalla.com')],
    ['empty signers', (t) => (envelopeOf(t).Signers = []), 'The Signers list is empty; an envelope anyone may sign has no list'],
    [
      'a signer twice',
      (t) => (envelopeOf(t).Signers = ['odin.valhalla.com', 'odin.valhalla.com']),
      'The Signers list names an identity twice',
    ],
    ['base64 without padding', (t) => (signatureOf(t).DataHash = (signatureOf(t).DataHash as string).replace(/=+$/, ''))],
    ['base64url', (t) => (contentOf(t).ContentNonce = base64Url(new Uint8Array(32).fill(0xfb)))],
    [
      'base64 with a space in it',
      (t) => (signatureOf(t).DataHash = (signatureOf(t).DataHash as string).replace(/^(.{8})/, '$1 ')),
    ],
    ['base64 with bits set beyond the last byte', (t) => (signatureOf(t).DataHash = withStrayBits(signatureOf(t).DataHash as string))],
    ['short nonce', (t) => (contentOf(t).ContentNonce = base64(new Uint8Array(16))), 'Contents[0] needs a ContentNonce of 32 bytes'],
    ['short content hash', (t) => (contentOf(t).ContentHash = base64(new Uint8Array(31)))],
    ['short data hash', (t) => (closureOf(t).DataHash = base64(new Uint8Array(20)))],
    ['signature in DER', (t) => (signatureOf(t).Signature = base64(new Uint8Array([0x30, 0x06, 0x02, 0x01, 0x01, 0x02, 0x01, 0x01])))],
    ['role not text', (t) => (signatureOf(t).Role = 7)],
    ['info not an object', (t) => (envelopeOf(t).AdditionalInfo = 'title')],
    ['signatures not a list', (t) => (t.Signatures = signatureOf(t))],
    ['closures not a list', (t) => (t.NotariusPublicus = closureOf(t))],
    ['a signature that is not an object', (t) => (t.Signatures = ['odin.valhalla.com'])],
  ]

  it.each(refusals)('refuses: %s', async (_, change, message) => {
    const t = tree()
    change(t)

    const refused = await refusal(t)

    expect(refused).not.toBe('read')
    if (message) expect(refused).toBe(message)
  })

  it.each([
    '{"Envelope":{"Version":1,"EnvelopeType":"document","TimeStamp":"2026-12-26T14:16:54Z","Contents":[]}}',
    '{"Envelope":null}',
    '[]',
    '"envelope"',
    '',
    '{',
  ])('refuses what is no signed envelope: %s', async (json) => {
    await expect(readSignedEnvelope(json)).rejects.toThrow(EnvelopeRefused)
  })

  it('takes lists with nothing in them left out, and optional members left out', async () => {
    const t = tree()
    delete t.NotariusPublicus
    delete t.Signatures
    delete envelopeOf(t).EnvelopeSubType
    delete envelopeOf(t).Signers
    delete envelopeOf(t).AdditionalInfo

    const read = await readSignedEnvelope(canonicalJson(t))

    expect(read.Signatures).toEqual([])
    expect(read.NotariusPublicus).toEqual([])
    expect(Object.keys(read.Envelope)).toEqual(['Version', 'EnvelopeType', 'TimeStamp', 'Contents'])
  })

  it('puts the signatures in order, by time and then by identity, however they were written', async () => {
    const t = tree()
    ;(t.Signatures as JsonObject[]).reverse()
    expect((t.Signatures as JsonObject[]).map((s) => s.Identity)).toEqual(['thor.valhalla.com', 'odin.valhalla.com'])

    const read = await readSignedEnvelope(canonicalJson(t))

    expect(read.Signatures.map((s) => s.Identity)).toEqual(['odin.valhalla.com', 'thor.valhalla.com'])
    expect((await checkIntact(read)).problem).toBeUndefined()
  })

  it('holds the free-form info as it is, and to the values the format allows', async () => {
    const t = tree()
    expect((await readSignedEnvelope(canonicalJson(t))).Envelope.AdditionalInfo).toEqual(envelopeOf(t).AdditionalInfo)

    for (const value of ['null', '1500.5', '{"amount":1500.5}', '[1,2.5]', '{"currency":null}', '9007199254740994']) {
      const json = canonicalJson(t).replace('"price":"1500.00 EUR"', `"price":${value}`)
      expect(json).toContain(`"price":${value}`)
      await expect(readSignedEnvelope(json), value).rejects.toThrow(EnvelopeRefused)
    }
  })

  it('counts the levels of nesting from the document: 61 fit inside AdditionalInfo', async () => {
    const nested = (levels: number): JsonValue => (levels === 0 ? 'x' : [nested(levels - 1)])
    const withInfo = (levels: number) => {
      const t = tree()
      ;(envelopeOf(t).AdditionalInfo as JsonObject).deep = nested(levels)
      return t
    }

    expect(await refusal(withInfo(61))).toBe('read')
    expect(await refusal(withInfo(62))).toContain('64 levels')
    expect((await checkIntact(withInfo(62) as never)).problem).toContain('64 levels')
  })
})

//
// SPEC.md, "An identity": the rules of its name. A reader refuses a name that breaks one of them, wherever an
// identity stands: in a signature, in a closure and on the Signers list
//

const labelOf63 = 'a'.repeat(63)
const labels = (count: number) => Array(count).fill('a').join('.')

const namesNoIdentityHas: [string, string][] = [
  ['no characters', ''],
  ['two characters, one label', 'ab'],
  ['two characters, an empty label', 'a.'],
  ['256 characters', `${labelOf63}.${labelOf63}.${labelOf63}.${'a'.repeat(62)}.b`],
  ['one label', 'localhost'],
  ['127 labels', labels(127)],
  ['starts with a dot', '.odin.valhalla.com'],
  ['ends with a dot', 'odin.valhalla.com.'],
  ['two dots together', 'odin..valhalla.com'],
  ['a first label of 64 characters', `${labelOf63}a.valhalla.com`],
  ['a last label of 64 characters', `odin.valhalla.${labelOf63}a`],
  ['the first label starts with a hyphen', '-odin.valhalla.com'],
  ['the first label ends with a hyphen', 'odin-.valhalla.com'],
  ['a middle label starts with a hyphen', 'odin.-valhalla.com'],
  ['a middle label ends with a hyphen', 'odin.valhalla-.com'],
  ['the last label starts with a hyphen', 'odin.valhalla.-com'],
  ['the last label ends with a hyphen', 'odin.valhalla.com-'],
  ['an underscore', 'odin_allfather.valhalla.com'],
  ['a space inside', 'odin allfather.valhalla.com'],
  ['a space before', ' odin.valhalla.com'],
  ['a space after', 'odin.valhalla.com '],
  ['a line break after', 'odin.valhalla.com\n'],
  ['a slash', 'odin.valhalla.com/'],
  ['a port', 'odin.valhalla.com:443'],
  ['an at sign', 'odin@valhalla.com'],
  ['a star', '*.valhalla.com'],
  ['a letter outside ASCII, in Latin-1', 'ødin.valhalla.com'],
  ['a letter outside ASCII, beyond Latin-1', 'οdin.valhalla.com'],
  ['a capital first', 'Odin.valhalla.com'],
  ['a last label in capitals', 'odin.valhalla.COM'],
  ['all capitals', 'ODIN.VALHALLA.COM'],
]

const namesAnIdentityMayHave: [string, string][] = [
  ['three characters', 'a.b'],
  ['255 characters', `${labelOf63}.${labelOf63}.${labelOf63}.${'a'.repeat(61)}.b`],
  ['two labels', 'valhalla.com'],
  ['126 labels', labels(126)],
  ['labels of 63 characters', `${labelOf63}.valhalla.${labelOf63}`],
  ['hyphens inside a label', 'o-d--in.val-halla.com'],
  ['a label that starts xn--', 'xn--din-0na.valhalla.com'],
  ['digits only', '1.2'],
  ['digits first and last in a label', '0odin9.valhalla.com'],
]

const places: [string, (t: JsonObject, name: string) => void][] = [
  ['Signatures[0].Identity', (t, name) => (signatureOf(t).Identity = name)],
  ['NotariusPublicus[0].Identity', (t, name) => (closureOf(t).Identity = name)],
  ['Envelope.Signers[0]', (t, name) => (envelopeOf(t).Signers = [name])],
  ['Envelope.Signers[2]', (t, name) => (envelopeOf(t).Signers as string[]).push(name)],
]

describe('an identity', () => {
  it.each(namesNoIdentityHas)('is not a name with %s', async (_, name) => {
    expect(isIdentity(name)).toBe(false)

    for (const [where, put] of places) {
      const t = tree()
      put(t, name)
      expect(await refusal(t), where).toBe(`${where} has to be an identity: a domain name in lower case`)
    }
  })

  it.each(namesAnIdentityMayHave)('may be a name with %s', async (_, name) => {
    expect(isIdentity(name)).toBe(true)

    for (const [where, put] of places) {
      const t = tree()
      put(t, name)
      expect(await refusal(t), where).toBe('read')
    }
  })
})

//
// A time: ISO 8601 in UTC to the second, in the one spelling, and a real date and time
//

const wrongTimes: [string, JsonValue][] = [
  // Not text
  ['a number of milliseconds', 1798294614554],
  ['a number of seconds', 1798294614],
  ['zero', 0],
  ['true', true],
  ['a list', ['2026-12-26T14:16:54Z']],
  ['an object', { time: '2026-12-26T14:16:54Z' }],

  // Text in another spelling of a real time
  ['a number as text', '1798294614'],
  ['a fraction', '2026-12-26T14:16:54.000Z'],
  ['a fraction of one digit', '2026-12-26T14:16:54.5Z'],
  ['a fraction with a comma', '2026-12-26T14:16:54,5Z'],
  ['an offset of zero', '2026-12-26T14:16:54+00:00'],
  ['an offset of zero with a minus', '2026-12-26T14:16:54-00:00'],
  ['an offset of zero without a colon', '2026-12-26T14:16:54+0000'],
  ['another offset', '2026-12-26T15:16:54+01:00'],
  ['no Z', '2026-12-26T14:16:54'],
  ['a small z', '2026-12-26T14:16:54z'],
  ['a small t', '2026-12-26t14:16:54Z'],
  ['a space for the T', '2026-12-26 14:16:54Z'],
  ['no seconds', '2026-12-26T14:16Z'],
  ['a date alone', '2026-12-26'],
  ['the basic format', '20261226T141654Z'],
  ['a week date', '2026-W52-6T14:16:54Z'],
  ['a day of the year', '2026-360T14:16:54Z'],
  ['a month of one digit', '2026-1-26T14:16:54Z'],
  ['an hour of one digit', '2026-12-26T4:16:54Z'],
  ['a year of two digits', '26-12-26T14:16:54Z'],
  ['a year of five digits', '12026-12-26T14:16:54Z'],
  ['a year with a sign', '+2026-12-26T14:16:54Z'],
  ['a year of six digits with a sign', '+002026-12-26T14:16:54Z'],
  ['a space in front', ' 2026-12-26T14:16:54Z'],
  ['a space behind', '2026-12-26T14:16:54Z '],
  ['a line break behind', '2026-12-26T14:16:54Z\n'],
  ['digits of another script', '٢٠٢٦-12-26T14:16:54Z'],
  ['full-width digits', '２０２６-12-26T14:16:54Z'],
  ['another kind of dash', '2026–12–26T14:16:54Z'],
  ['day before month', '26-12-2026T14:16:54Z'],
  ['words', 'Saturday, 26 December 2026 14:16:54'],
  ['empty text', ''],

  // The one spelling of a time that does not exist
  ['the 30th of February', '2026-02-30T12:00:00Z'],
  ['the 29th of February in a year that is no leap year', '2027-02-29T12:00:00Z'],
  ['the 29th of February 1900', '1900-02-29T12:00:00Z'],
  ['the 31st of April', '2026-04-31T12:00:00Z'],
  ['month 13', '2026-13-01T12:00:00Z'],
  ['month 0', '2026-00-10T12:00:00Z'],
  ['day 0', '2026-12-00T12:00:00Z'],
  ['hour 24', '2026-12-26T24:00:00Z'],
  ['minute 60', '2026-12-26T14:60:00Z'],
  ['second 60', '2026-12-31T23:59:60Z'],
  ['the year 0000', '0000-01-01T00:00:00Z'],
]

describe('a time', () => {
  it.each(wrongTimes)('is refused when it is %s', async (_, time) => {
    if (typeof time === 'string') expect(readTime(time)).toBeUndefined()

    for (const [where, part] of [
      ['Envelope', envelopeOf],
      ['Signatures[0]', signatureOf],
      ['NotariusPublicus[0]', closureOf],
    ] as const) {
      const t = tree()
      part(t).TimeStamp = time
      expect(await refusal(t), where).toBe(
        `${where}.TimeStamp has to be a time in UTC to the second, written as text like 2026-12-26T14:16:54Z`,
      )
    }
  })

  it.each([
    ['0001-01-01T00:00:00Z', -62135596800],
    ['1969-12-31T23:59:59Z', -1],
    ['1970-01-01T00:00:00Z', 0],
    ['2000-02-29T12:00:00Z', 951825600],
    ['2028-02-29T23:59:59Z', 1835481599],
    ['2026-12-31T00:00:00Z', 1798675200],
    ['2026-12-26T14:16:54Z', 1798294614],
    ['9999-12-31T23:59:59Z', 253402300799],
  ])('is read when it is %s', async (time, seconds) => {
    expect(readTime(time)).toBe(seconds)
    expect(writeTime(new Date(seconds * 1000), 'The envelope')).toBe(time)

    const t = tree()
    envelopeOf(t).TimeStamp = time
    expect(await refusal(t)).toBe('read')
  })

  it('is cut to the whole second it is in when it is written', () => {
    expect(writeTime(new Date(Date.UTC(2026, 11, 26, 14, 16, 54, 999)), 'The envelope')).toBe('2026-12-26T14:16:54Z')
    expect(writeTime(new Date(-1), 'The envelope'), 'before 1970: the second it is in, not the one after').toBe('1969-12-31T23:59:59Z')
    expect(writeTime(new Date(253402300799999), 'The envelope')).toBe('9999-12-31T23:59:59Z')
  })

  it.each([-62135596800001, 253402300800000, NaN])('is not written when four digits cannot say its year: %s', (milliseconds) => {
    expect(() => writeTime(new Date(milliseconds), 'The envelope')).toThrow('The envelope has a TimeStamp outside the years 0001 to 9999')
  })
})

//
// The text of a key. PublicKeyJwkBase64Url is base64url without padding in the one spelling of its bytes, and
// so are the JWK's x and y; the JWK is JSON by the format's own rules; a JWK with a d is not a public key.
//

const odin = testKey('odin.valhalla.com')
const { x, y, d } = odin.privateKeyJwk as { x: string; y: string; d: string }

const keyText = (jwk: string) => base64Url(utf8(jwk))
const plainJwk = (x: string, y: string) => `{"kty":"EC","crv":"P-384","x":"${x}","y":"${y}"}`
const browserJwk = (x: string, y: string) => `{"crv":"P-384","ext":true,"key_ops":["verify"],"kty":"EC","x":"${x}","y":"${y}"}`
const browserPrivateJwk = `{"crv":"P-384","d":"${d}","ext":true,"key_ops":["sign"],"kty":"EC","x":"${x}","y":"${y}"}`
// The ? and the > make one base64 group each come out as the 62nd and the 63rd character
const jwkWithAKid = (x: string, y: string) => `{"kty":"EC","crv":"P-384","x":"${x}","y":"${y}","kid":"a?bc>d"}`
const goodJwkWith = (before: string, after: string) => `{${before}"kty":"EC","crv":"P-384","x":"${x}","y":"${y}"${after}}`
const inTheStandardAlphabet = (text: string) => text.replace(/-/g, '+').replace(/_/g, '/')
const insertAt = (text: string, at: number, inserted: string) => text.slice(0, at) + inserted + text.slice(at)
const withABitSetBeyondTheLastByte = (text: string) => {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'
  return text.slice(0, -1) + alphabet[alphabet.indexOf(text.at(-1)!) + 1]
}

const data = utf8('what is signed')

// A text that is not a key is not one wherever a key is read
async function expectNotAKey(text: string) {
  const signer = await signerOf(odin.identity)

  expect(await isPublicKey(text)).toBe(false)
  expect(isSameKey(text, text), 'with itself').toBe(false)
  expect(isSameKey(text, odin.publicKeyJwkBase64Url), 'with the key, first').toBe(false)
  expect(isSameKey(odin.publicKeyJwkBase64Url, text), 'with the key, second').toBe(false)
  expect(await verify(text, data, await signer.sign(data))).toBe(false)

  // A document that is good but for the key text: the signature is odin's, over the signature as it is written
  const t = tree()
  delete t.NotariusPublicus
  const signature = signatureOf(t)
  signature.PublicKeyJwkBase64Url = text
  delete signature.Signature
  signature.Signature = base64(await signer.sign(canonicalJsonBytes(signature)))
  expect(await refusal(t)).toContain('needs a public key on P-384 as a base64url JWK')
}

describe('the text of a key', () => {
  it('has - or _ in the x and the y of the key these tests use, so each has another text in the standard alphabet', () => {
    expect(inTheStandardAlphabet(x)).not.toBe(x)
    expect(inTheStandardAlphabet(y)).not.toBe(y)
    expect(isSameKey(keyText(plainJwk(x, y)), odin.publicKeyJwkBase64Url)).toBe(true)
  })

  it.each([
    ['as the server writes it', plainJwk(x, y)],
    ['as a browser exports it', browserJwk(x, y)],
    ['with a kid', jwkWithAKid(x, y)],
    ['with whitespace in the JSON', ' ' + browserJwk(x, y).replace(/,/g, ' ,\n') + '\n'],
  ])('is the key when the JWK is written %s, and the text is kept as it is', async (_, jwk) => {
    const text = keyText(jwk)
    const signer = await signerOf(odin.identity)

    expect(await isPublicKey(text)).toBe(true)
    expect(isSameKey(text, odin.publicKeyJwkBase64Url)).toBe(true)
    expect(await verify(text, data, await signer.sign(data))).toBe(true)

    const t = tree()
    delete t.NotariusPublicus
    const signature = signatureOf(t)
    signature.PublicKeyJwkBase64Url = text
    delete signature.Signature
    signature.Signature = base64(await signer.sign(canonicalJsonBytes(signature)))
    const read = await readSignedEnvelope(canonicalJson(t))
    expect((await checkIntact(read)).problem).toBeUndefined()
    expect(read.Signatures[0].PublicKeyJwkBase64Url).toBe(text)
  })

  const spellings: [string, string, string][] = [
    ['the key text with padding, one =', keyText(browserJwk(x, y)), keyText(browserJwk(x, y)) + '='],
    ['the key text with padding, two =', keyText(browserJwk(x, y) + '  '), keyText(browserJwk(x, y) + '  ') + '=='],
    ['the key text in the standard alphabet', keyText(jwkWithAKid(x, y)), inTheStandardAlphabet(keyText(jwkWithAKid(x, y)))],
    ['the key text with whitespace in it', keyText(plainJwk(x, y)), insertAt(keyText(plainJwk(x, y)), 64, ' \t\r\n')],
    ['the key text followed by a line break', keyText(plainJwk(x, y)), keyText(plainJwk(x, y)) + '\n'],
    [
      'the key text with a bit set beyond its last byte',
      keyText(browserJwk(x, y)),
      withABitSetBeyondTheLastByte(keyText(browserJwk(x, y))),
    ],
    ['x in the standard alphabet', keyText(plainJwk(x, y)), keyText(plainJwk(inTheStandardAlphabet(x), y))],
    ['y in the standard alphabet', keyText(plainJwk(x, y)), keyText(plainJwk(x, inTheStandardAlphabet(y)))],
    ['x with whitespace in it', keyText(plainJwk(x, y)), keyText(plainJwk(insertAt(x, 32, '    '), y))],
    ['y with whitespace in it', keyText(plainJwk(x, y)), keyText(plainJwk(x, insertAt(y, 32, '    ')))],
    ['x with padding', keyText(plainJwk(x, y)), keyText(plainJwk(x + '=', y))],
    ['y with padding', keyText(plainJwk(x, y)), keyText(plainJwk(x, y + '='))],
    ['x with padding to a whole group', keyText(plainJwk(x, y)), keyText(plainJwk(x + '====', y))],
    ['y with padding to a whole group', keyText(plainJwk(x, y)), keyText(plainJwk(x, y + '===='))],
  ]

  it.each(spellings)('has one spelling: not %s', async (_, good, bad) => {
    expect(bad).not.toBe(good)
    expect(await isPublicKey(good)).toBe(true)
    expect(isSameKey(good, odin.publicKeyJwkBase64Url)).toBe(true)

    await expectNotAKey(bad)
  })

  const halfAPair = '\\' + 'ud800'

  it.each([
    ['half a surrogate pair in x', `{"kty":"EC","crv":"P-384","x":"${halfAPair}","y":"AA"}`],
    ['half a surrogate pair in kty', `{"kty":"${halfAPair}"}`],
    ['half a surrogate pair in a member that is not used', goodJwkWith('', `,"note":"${halfAPair}"`)],
    ['half a surrogate pair in the name of the first member', goodJwkWith(`"${halfAPair}":1,`, '')],
    ['half a surrogate pair in the name of the last member', goodJwkWith('', `,"${halfAPair}":1`)],
    ['x twice', goodJwkWith('', `,"x":"${x}"`)],
    ['a member that is not used twice', goodJwkWith('"ext":true,', ',"ext":true')],
    ['null', goodJwkWith('', ',"use":null')],
    ['a decimal', goodJwkWith('', ',"n":1.5')],
    ['the private key, as a browser exports it', browserPrivateJwk],
    ['d after the four members', goodJwkWith('', `,"d":"${d}"`)],
    ['d before the four members', goodJwkWith(`"d":"${d}",`, '')],
    ['a d that is no key', goodJwkWith('', ',"d":true')],
    ['another kty', plainJwk(x, y).replace('"EC"', '"OKP"')],
    ['another curve', plainJwk(x, y).replace('P-384', 'P-256')],
    ['an x of 47 bytes', plainJwk(base64Url(new Uint8Array(47)), y)],
    ['a y that is a number', plainJwk(x, y).replace(`"${y}"`, '1')],
    ['no y', `{"kty":"EC","crv":"P-384","x":"${x}"}`],
    ['a list', `[${plainJwk(x, y)}]`],
    ['a point that is not on the curve', plainJwk(x, base64Url(new Uint8Array(48).fill(1)))],
    ['nothing', ''],
  ])('is not a key when its JWK holds %s', async (_, jwk) => {
    expect(await isPublicKey(keyText(goodJwkWith('', '')))).toBe(true)

    const text = keyText(jwk)
    expect(await isPublicKey(text)).toBe(false)
    const t = tree()
    signatureOf(t).PublicKeyJwkBase64Url = text
    expect(await refusal(t)).toContain('needs a public key on P-384 as a base64url JWK')
  })

  it('is not a key when its JWK is not UTF-8', async () => {
    const bytes = utf8(goodJwkWith('', ',"note":"?"'))
    bytes[bytes.lastIndexOf(0x3f)] = 0xff

    await expectNotAKey(base64Url(bytes))
  })

  it('is the same key as another text of the same point, and no other', () => {
    const thor = testKey('thor.valhalla.com').publicKeyJwkBase64Url

    expect(isSameKey(keyText(browserJwk(x, y)), keyText(jwkWithAKid(x, y)))).toBe(true)
    expect(isSameKey(odin.publicKeyJwkBase64Url, thor)).toBe(false)
    expect(jwkOf(odin.publicKeyJwkBase64Url)).toBe(plainJwk(x, y))
  })
})
