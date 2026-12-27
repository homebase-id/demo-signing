import { cbcDecrypt } from '@homebase-id/js-lib/helpers'
import { blake3 } from '@noble/hashes/blake3.js'
import { describe, expect, it } from 'vitest'
import { checkIntact, checkKeysConfirmed, contentMatches, readSignedEnvelope } from '../envelope'
import { signerWithANewKey } from '../envelope/testSupport'
import { pieceLength } from '../files/encryptPayload'
import { lockContentHash } from '../files/payloadHash'
import type { SigningUpload } from '../files/storedSigning'
import { bytesOf, bytesOfLength, hex, print } from '../files/testSupport'
import { signAndStore, stepInWords, type SigningStep } from './signFiles'
import { envelopeAsJson } from './signText'

const identity = 'frodo.dotyou.cloud'
const contract = bytesOfLength(pieceLength + 1025)
const annex = new TextEncoder().encode('Annex: one second breakfast.\n')
const theFiles = () => [
  new File([contract], 'Contract with Sam.pdf', { type: 'application/pdf' }),
  new File([annex], 'annex.txt', { type: 'text/plain' }),
  new File([], 'empty.bin'),
]
const plainOf = [contract, annex, new Uint8Array()]

const signedAndStored = async () => {
  const signer = await signerWithANewKey(identity)
  const stored: SigningUpload[] = []
  const steps: SigningStep[] = []
  const signed = await signAndStore(theFiles(), signer, async (upload) => void stored.push(upload), (step) => steps.push(step))
  return { signer, signed, stored, steps }
}

describe('signing files', () => {
  it('makes one envelope, version 1, with one content for each file, named by the name of the file, in their order', async () => {
    const { signed } = await signedAndStored()

    const { Contents: contents, TimeStamp: timeStamp, ...rest } = signed.Envelope
    expect(rest).toEqual({ Version: 1, EnvelopeType: 'document', EnvelopeSubType: 'files' })
    expect(Math.abs(Date.parse(timeStamp) - Date.now())).toBeLessThan(5000)
    expect(contents.map((content) => [content.Name, content.ContentLength, content.ContentHashAlgorithm])).toEqual([
      ['Contract with Sam.pdf', contract.length, 'SHA-256'],
      ['annex.txt', annex.length, 'SHA-256'],
      ['empty.bin', 0, 'SHA-256'],
    ])
  })

  it('signs the plain bytes: each content is what the format makes of the bytes of its file, with a nonce of its own', async () => {
    const { signed } = await signedAndStored()
    const contents = signed.Envelope.Contents

    for (const [i, content] of contents.entries()) expect(await contentMatches(content, plainOf[i]), content.Name).toBe(true)
    expect(await contentMatches(contents[1], contract), 'the bytes of another file').toBe(false)
    expect(new Set(contents.map((content) => content.ContentNonce)).size).toBe(3)
  })

  it('gives an envelope that checks out: intact, and signed once, by the identity with the key given', async () => {
    const { signed, signer } = await signedAndStored()

    expect(await checkIntact(signed)).toEqual({ intact: true, complete: false })
    expect(await checkKeysConfirmed(signed, async () => signer.publicKeyJwk)).toEqual({ keysConfirmed: true, notConfirmed: [] })
    expect(signed.Signatures.map((signature) => signature.Identity)).toEqual([identity])
    expect(signed.NotariusPublicus).toEqual([])
  })

  it('stores once: a payload for each file and the envelope as one more, all encrypted with one key', async () => {
    const { stored } = await signedAndStored()

    expect(stored.length).toBe(1)
    const { fileKey, payloads } = stored[0]
    expect(fileKey.length).toBe(16)
    expect(payloads.map((payload) => payload.key)).toEqual(['file0001', 'file0002', 'file0003', 'envelope'])
    for (const [i, payload] of payloads.slice(0, 3).entries()) {
      const iv = 'iv' in payload ? payload.iv : undefined
      expect(print(await cbcDecrypt(await bytesOf(payload.payload), iv!, fileKey)), payload.key).toBe(print(plainOf[i]))
    }
    expect(new Set(payloads.map((payload) => hex(('iv' in payload && payload.iv) || new Uint8Array()))).size, 'an IV each').toBe(4)
  })

  it('stores the envelope as it is shown, as JSON, and the envelope does not list itself', async () => {
    const { signed, stored } = await signedAndStored()
    const envelope = stored[0].payloads[3]

    const iv = 'iv' in envelope ? envelope.iv : undefined
    const json = new TextDecoder().decode(await cbcDecrypt(await bytesOf(envelope.payload), iv!, stored[0].fileKey))

    expect(json).toBe(envelopeAsJson(signed))
    expect(await readSignedEnvelope(json)).toEqual(signed)
    expect(envelope.payload.type).toBe('application/json')
    expect(signed.Envelope.Contents.map((content) => content.Name)).toEqual(['Contract with Sam.pdf', 'annex.txt', 'empty.bin'])
  })

  it('gives every payload its hash, the envelope too: BLAKE3 of the stored bytes, and of the plain bytes locked with the key', async () => {
    const { signed, stored } = await signedAndStored()
    const { fileKey, payloads } = stored[0]
    const plain = [...plainOf, new TextEncoder().encode(envelopeAsJson(signed))]

    for (const [i, payload] of payloads.entries()) {
      const iv = 'iv' in payload ? payload.iv : undefined
      expect(payload.hash?.algorithm, payload.key).toBe('blake3')
      expect(hex(payload.hash!.storedHash), payload.key).toBe(hex(blake3(await bytesOf(payload.payload))))
      expect(hex(payload.hash!.contentHash), payload.key).toBe(hex(await lockContentHash(blake3(plain[i]), fileKey, iv!)))
    }
  })

  it('makes a new key for every signing', async () => {
    const one = await signedAndStored()
    const other = await signedAndStored()

    expect(hex(one.stored[0].fileKey)).not.toBe(hex(other.stored[0].fileKey))
  })

  it('says the step it is on, and the file: each file, then signing, then storing', async () => {
    const { steps } = await signedAndStored()

    expect(steps.map((step) => stepInWords(step, identity))).toEqual([
      'Reading and encrypting Contract with Sam.pdf…',
      'Reading and encrypting annex.txt…',
      'Reading and encrypting empty.bin…',
      'Signing…',
      'Storing in frodo.dotyou.cloud…',
    ])
  })

  it('stores nothing when the signature is not made', async () => {
    const signer = await signerWithANewKey(identity)
    const another = await signerWithANewKey(identity)
    let stored = 0

    const signing = signAndStore(theFiles(), { ...signer, sign: another.sign }, async () => void stored++)

    await expect(signing).rejects.toThrow("Not the signature of frodo.dotyou.cloud's key over the bytes to sign")
    expect(stored).toBe(0)
  })

  it('fails when the identity does not take the files', async () => {
    const signer = await signerWithANewKey(identity)

    const signing = signAndStore(theFiles(), signer, () => Promise.reject(new Error('refused')))

    await expect(signing).rejects.toThrow('refused')
  })

  it('hands the key that signs the bytes to sign and nothing of the files', async () => {
    const signer = await signerWithANewKey(identity)
    const seen: Uint8Array[] = []

    await signAndStore(
      theFiles(),
      { ...signer, sign: (bytes) => (seen.push(bytes), signer.sign(bytes)) },
      async () => {},
    )

    expect(seen.length).toBe(1)
    expect(new TextDecoder().decode(seen[0])).not.toContain('second breakfast')
  })
})
