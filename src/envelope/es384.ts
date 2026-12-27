import { decodeBase64Url, encodeBase64Url } from './base64'
import { decodeUtf8, parseJson } from './canonicalJson'
import { EnvelopeRefused } from './refused'

export const es384 = 'ES384'
export const curve = 'P-384'
export const coordinateLength = 48
export const signatureLength = 2 * coordinateLength

interface Point {
  x: Uint8Array
  y: Uint8Array
}

// The JWK's text is kept as it is: its base64url is what a signature carries and covers
export function keyTextOfJwk(publicKeyJwk: string): string {
  return encodeBase64Url(new TextEncoder().encode(publicKeyJwk))
}

export async function isPublicKey(publicKeyJwkBase64Url: string): Promise<boolean> {
  return (await importKey(publicKeyJwkBase64Url)) !== undefined
}

// The same point, however each JWK is written
export function isSameKey(publicKeyJwkBase64UrlA: string, publicKeyJwkBase64UrlB: string): boolean {
  const a = readPoint(publicKeyJwkBase64UrlA)
  const b = readPoint(publicKeyJwkBase64UrlB)
  return a !== undefined && b !== undefined && sameBytes(a.x, b.x) && sameBytes(a.y, b.y)
}

export async function verify(publicKeyJwkBase64Url: string, data: Uint8Array, rawSignature: Uint8Array): Promise<boolean> {
  if (rawSignature.length !== signatureLength) return false

  const key = await importKey(publicKeyJwkBase64Url)
  if (!key) return false

  return crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-384' }, key, rawSignature as BufferSource, data as BufferSource)
}

export async function sha256(bytes: Uint8Array): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', bytes as BufferSource))
}

export function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && a.every((byte, i) => byte === b[i])
}

async function importKey(publicKeyJwkBase64Url: string): Promise<CryptoKey | undefined> {
  const point = readPoint(publicKeyJwkBase64Url)
  if (!point) return undefined

  // outside the try: without Web Crypto nothing is a key, and that is not the key's fault
  const subtle = crypto.subtle
  if (!subtle) throw new Error('Web Crypto is not available: a page needs https or localhost for it')

  try {
    // refuses a point that is not on the curve
    return await subtle.importKey(
      'jwk',
      { kty: 'EC', crv: curve, x: encodeBase64Url(point.x), y: encodeBase64Url(point.y) },
      { name: 'ECDSA', namedCurve: curve },
      true,
      ['verify'],
    )
  } catch {
    return undefined
  }
}

function readPoint(publicKeyJwkBase64Url: string): Point | undefined {
  const jwkUtf8 = decodeOneSpelling(publicKeyJwkBase64Url)
  if (!jwkUtf8) return undefined

  try {
    // By the format's own reader, so every implementation agrees on what a key is
    const jwk = parseJson(decodeUtf8(jwkUtf8))
    if (typeof jwk !== 'object' || Array.isArray(jwk) || text(jwk, 'kty') !== 'EC' || text(jwk, 'crv') !== curve)
      return undefined

    // d is the private key: such a JWK is not taken as a public key, whatever its d holds
    if (Object.hasOwn(jwk, 'd')) return undefined

    const x = decodeOneSpelling(text(jwk, 'x'))
    const y = decodeOneSpelling(text(jwk, 'y'))
    if (!x || !y || x.length !== coordinateLength || y.length !== coordinateLength) return undefined

    return { x, y }
  } catch (e) {
    if (e instanceof EnvelopeRefused) return undefined
    throw e
  }
}

function decodeOneSpelling(base64Url: string | undefined): Uint8Array | undefined {
  return base64Url ? decodeBase64Url(base64Url) : undefined
}

function text(jwk: Record<string, unknown>, member: string): string | undefined {
  const value = Object.hasOwn(jwk, member) ? jwk[member] : undefined
  return typeof value === 'string' ? value : undefined
}
