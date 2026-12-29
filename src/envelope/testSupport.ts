import { canonicalJsonBytes, parseJson, type JsonObject } from './canonicalJson'
import { bytesClosureCovers, type CurrentKeyOf } from './check'
import type { Signer } from './build'
import { sha256 } from './es384'
import type { EnvelopeSignature, SignedEnvelope } from './types'

// What the tests share: the vector files as they stand, the fixed test keys, and a closure made by hand

const files = import.meta.glob<string>('./vectors/**/*.json', { query: '?raw', import: 'default', eager: true })

export const vectorPaths = Object.keys(files)
  .map((path) => path.replace('./vectors/', ''))
  .sort()

export const vectorNames = (folder: 'valid' | 'invalid') =>
  vectorPaths.filter((path) => path.startsWith(folder + '/')).map((path) => path.slice(folder.length + 1))

export function vectorText(path: string): string {
  const text = files[`./vectors/${path}`]
  if (text === undefined) throw new Error(`no vector ${path}`)
  return text
}

// A member's text as it stands in the file, not parsed and written again: in written-another-way.json the formatting is the point
export function rawMember(json: string, name: string): string {
  let at = 0

  const next = () => {
    if (at >= json.length) throw new Error(`no member ${name}: the text ends`)
    return json[at]
  }
  const skipWhitespace = () => {
    while (at < json.length && ' \t\n\r'.includes(json[at])) at++
  }
  const skipText = () => {
    at++
    while (next() !== '"') at += json[at] === '\\' ? 2 : 1
    at++
  }
  const skipValue = () => {
    if (next() === '"') return skipText()
    if (!'{['.includes(json[at])) {
      while (!',}] \t\n\r'.includes(next())) at++
      return
    }
    let depth = 0
    do {
      if (next() === '"') {
        skipText()
        continue
      }
      if ('{['.includes(json[at])) depth++
      if ('}]'.includes(json[at])) depth--
      at++
    } while (depth > 0)
  }

  skipWhitespace()
  if (next() !== '{') throw new Error('not an object')
  at++
  for (;;) {
    skipWhitespace()
    const nameStart = at
    skipText()
    const memberName: string = JSON.parse(json.slice(nameStart, at))
    skipWhitespace()
    at++
    skipWhitespace()
    const valueStart = at
    skipValue()
    if (memberName === name) return json.slice(valueStart, at)
    skipWhitespace()
    if (next() !== ',') throw new Error(`no member ${name}`)
    at++
  }
}

export const signedEnvelopeText = (path: string) => rawMember(vectorText(path), 'signedEnvelope')

// A vector's signed envelope as a tree to change one thing in, and the parts of the tree
export const treeOf = (path: string) => parseJson(signedEnvelopeText(path)) as JsonObject
export const envelopeOf = (tree: JsonObject) => tree.Envelope as JsonObject
export const contentOf = (tree: JsonObject) => (envelopeOf(tree).Contents as JsonObject[])[0]
export const closuresOf = (tree: JsonObject) => tree.NotariusPublicus as JsonObject[]
export const signatureOf = (tree: JsonObject) => (tree.Signatures as JsonObject[])[0]
export const closureOf = (tree: JsonObject) => closuresOf(tree)[0]

interface TestKey {
  identity: string
  publicKeyJwkBase64Url: string
  privateKeyJwk: JsonWebKey
}

export const testKeys: TestKey[] = JSON.parse(vectorText('keys.json')).keys

export function testKey(identity: string): TestKey {
  const key = testKeys.find((k) => k.identity === identity)
  if (!key) throw new Error(`keys.json has no key for ${identity}`)
  return key
}

export const utf8 = (text: string) => new TextEncoder().encode(text)

export const hex = (bytes: Uint8Array) => Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')

export const base64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes))

export const fromBase64 = (text: string) => Uint8Array.from(atob(text), (character) => character.charCodeAt(0))

export const base64Url = (bytes: Uint8Array) => base64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

export const jwkOf = (publicKeyJwkBase64Url: string) =>
  new TextDecoder().decode(fromBase64(publicKeyJwkBase64Url.replace(/-/g, '+').replace(/_/g, '/')))

// Answers "keys confirmed" for the vectors: each identity's signing key is the one keys.json lists
export const keysOfTheVectors: CurrentKeyOf = async (identity) => {
  const key = testKeys.find((k) => k.identity === identity)
  return key && jwkOf(key.publicKeyJwkBase64Url)
}

const ecdsa = { name: 'ECDSA', namedCurve: 'P-384' }

async function signWith(privateKey: CryptoKey, bytes: Uint8Array): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-384' }, privateKey, bytes as BufferSource))
}

export async function signerOf(identity: string, more: Partial<Signer> = {}): Promise<Signer> {
  const key = testKey(identity)
  const privateKey = await crypto.subtle.importKey('jwk', key.privateKeyJwk, ecdsa, false, ['sign'])
  return { identity, publicKeyJwk: jwkOf(key.publicKeyJwkBase64Url), sign: (bytes) => signWith(privateKey, bytes), ...more }
}

// A key made now, exported as a browser exports one
export async function signerWithANewKey(identity: string, more: Partial<Signer> = {}): Promise<Signer> {
  const pair = await crypto.subtle.generateKey(ecdsa, true, ['sign', 'verify'])
  const publicKeyJwk = JSON.stringify(await crypto.subtle.exportKey('jwk', pair.publicKey))
  return { identity, publicKeyJwk, sign: (bytes) => signWith(pair.privateKey, bytes), ...more }
}

// A closure of whatever there is, for the tests of a reader: closeEnvelope makes none over what fails a check
export async function closeByHand(signed: SignedEnvelope, notarius: string, timeStamp: string): Promise<SignedEnvelope> {
  const signer = await signerOf(notarius)
  const covers = bytesClosureCovers(signed, signed.NotariusPublicus.length)
  const closure: JsonObject = {
    Version: 1,
    DataHash: base64(await sha256(covers)),
    DataHashAlgorithm: 'SHA-256',
    Identity: notarius,
    PublicKeyJwkBase64Url: testKey(notarius).publicKeyJwkBase64Url,
    TimeStamp: timeStamp,
    SignatureAlgorithm: 'ES384',
  }
  closure.Signature = base64(await signer.sign(canonicalJsonBytes(closure)))

  return { ...signed, NotariusPublicus: [...signed.NotariusPublicus, closure as unknown as EnvelopeSignature] }
}
