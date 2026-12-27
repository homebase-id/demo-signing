import { describe, expect, it } from 'vitest'
import { checkIntact, checkKeysConfirmed, readSignedEnvelope } from '../envelope'
import { base64, fromBase64, jwkOf, signerWithANewKey, utf8 } from '../envelope/testSupport'
import { envelopeAsJson, signText } from './signText'

const identity = 'frodo.dotyou.cloud'
const text = 'I owe Sam one second breakfast. Skíðblaðnir 😀\n'

describe('signing a text', () => {
  it('gives an envelope that checks out: intact, and signed by the identity with the key given', async () => {
    const key = await signerWithANewKey(identity)

    const signed = await signText(text, identity, key)

    expect(await checkIntact(signed)).toEqual({ intact: true, complete: false })
    expect(await checkKeysConfirmed(signed, async () => key.publicKeyJwk)).toEqual({ keysConfirmed: true, notConfirmed: [] })
    expect(signed.Signatures.length).toBe(1)
    expect(signed.Signatures[0].Identity).toBe(identity)
    expect(jwkOf(signed.Signatures[0].PublicKeyJwkBase64Url), "the key's own public half, as it was given").toBe(key.publicKeyJwk)
    expect(signed.NotariusPublicus).toEqual([])
  })

  it('makes a version 1 envelope of type document, subtype text, with one content: the text', async () => {
    const signed = await signText(text, identity, await signerWithANewKey(identity))

    const { Contents: contents, TimeStamp: timeStamp, ...rest } = signed.Envelope
    expect(rest).toEqual({ Version: 1, EnvelopeType: 'document', EnvelopeSubType: 'text' })
    expect(Math.abs(Date.parse(timeStamp) - Date.now())).toBeLessThan(5000)

    expect(contents.length).toBe(1)
    const bytes = utf8(text)
    const nonceThenText = new Uint8Array([...fromBase64(contents[0].ContentNonce), ...bytes])
    expect(contents[0]).toEqual({
      Name: 'text',
      ContentHash: base64(new Uint8Array(await crypto.subtle.digest('SHA-256', nonceThenText))),
      ContentHashAlgorithm: 'SHA-256',
      ContentLength: bytes.length,
      ContentNonce: contents[0].ContentNonce,
    })
    expect(bytes.length, 'the length is in bytes, not characters').toBeGreaterThan(text.length)
  })

  it('hands the bytes to sign to the key and nothing else', async () => {
    const key = await signerWithANewKey(identity)
    const seen: Uint8Array[] = []

    await signText(text, identity, {
      publicKeyJwk: key.publicKeyJwk,
      sign: (bytes) => {
        seen.push(bytes)
        return key.sign(bytes)
      },
    })

    expect(seen.length).toBe(1)
    expect(new TextDecoder().decode(seen[0])).not.toContain('second breakfast')
  })

  it('signs nothing with a key that is not the one named', async () => {
    const key = await signerWithANewKey(identity)
    const another = await signerWithANewKey(identity)

    await expect(signText(text, identity, { publicKeyJwk: key.publicKeyJwk, sign: another.sign })).rejects.toThrow(
      "Not the signature of frodo.dotyou.cloud's key over the bytes to sign",
    )
  })

  it('is shown as JSON that reads back as the same envelope', async () => {
    const signed = await signText(text, identity, await signerWithANewKey(identity))

    const shown = envelopeAsJson(signed)

    expect(shown).toContain('\n  "Envelope": {\n')
    expect(await readSignedEnvelope(shown)).toEqual(signed)
  })
})
