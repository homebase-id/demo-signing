import { blake3 } from '@noble/hashes/blake3.js'
import { describe, expect, it } from 'vitest'
import { checkIntact, checkKeysConfirmed, contentMatches, readSignedEnvelope } from '../envelope'
import { hex, signerWithANewKey, utf8 } from '../envelope/testSupport'
import { lockContentHash } from '../files/payloadHash'
import { annex, blobBytes, contract, envelopeOf, identity, newContract, opened, print, sam, signedIntoAStore, theFiles } from '../files/testSupport'
import { envelopeAsJson } from '../sign/signText'
import { signAndSend, stepInWords } from './signAndSend'
import type { ContractUpload } from '../files/contractFile'

const withAnEmptyFile = () => [...theFiles(), new File([], 'empty.bin')]
const plainOf = [contract, annex, new Uint8Array()]
const signedAndStored = () => signedIntoAStore({ files: withAnEmptyFile() })

describe('a new contract', () => {
  it('makes one envelope that holds who signs, the title, the organizer, the deadline, and each file by its name, in their order', async () => {
    const { signed } = await signedAndStored()

    const { Contents: contents, TimeStamp: timeStamp, ...rest } = signed.Envelope
    expect(rest).toEqual({
      Version: 1,
      EnvelopeType: 'contract',
      Signers: [identity, sam],
      AdditionalInfo: { title: 'A contract with Sam', organizer: identity, deadline: '2026-12-31T22:59:59Z' },
    })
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

  it('is signed once, by the organizer with the key given: intact, and complete only when nobody else signs', async () => {
    const { signed, signer } = await signedAndStored()

    expect(await checkIntact(signed)).toEqual({ intact: true, complete: false })
    expect(await checkIntact((await signedIntoAStore({ signers: [identity] })).signed)).toEqual({ intact: true, complete: true })
    expect(await checkKeysConfirmed(signed, async () => signer.publicKeyJwk)).toEqual({ keysConfirmed: true, notConfirmed: [] })
    expect(signed.Signatures.map((signature) => signature.Identity)).toEqual([identity])
    expect(signed.NotariusPublicus).toEqual([])
  })

  it('stores once: a payload for each file and the envelope as one more, all encrypted with one key', async () => {
    const { uploads } = await signedAndStored()

    expect(uploads.length).toBe(1)
    const { fileKey, payloads } = uploads[0]
    expect(fileKey.length).toBe(16)
    expect(payloads.map((payload) => payload.key)).toEqual(['file0001', 'file0002', 'file0003', 'envelope'])
    for (const [i, payload] of payloads.slice(0, 3).entries()) expect(print(await opened(payload, fileKey)), payload.key).toBe(print(plainOf[i]))
    expect(new Set(payloads.map((payload) => hex(payload.iv))).size, 'an IV each').toBe(4)
  })

  it('stores the envelope as it is shown, as JSON, and the envelope does not list itself', async () => {
    const { signed, uploads } = await signedAndStored()
    const envelope = uploads[0].payloads[3]

    const json = new TextDecoder().decode(await opened(envelope, uploads[0].fileKey))

    expect(json).toBe(envelopeAsJson(signed))
    expect(await readSignedEnvelope(json)).toEqual(signed)
    expect(envelope.payload.type).toBe('application/json')
    expect(signed.Envelope.Contents.map((content) => content.Name)).toEqual(['Contract with Sam.pdf', 'annex.txt', 'empty.bin'])
  })

  it('gives every payload its hash, the envelope too: BLAKE3 of the stored bytes, and of the plain bytes locked with the key', async () => {
    const { signed, uploads } = await signedAndStored()
    const { fileKey, payloads } = uploads[0]
    const plain = [...plainOf, utf8(envelopeAsJson(signed))]

    for (const [i, payload] of payloads.entries()) {
      expect(payload.hash?.algorithm, payload.key).toBe('blake3')
      expect(hex(payload.hash!.storedHash), payload.key).toBe(hex(blake3(await blobBytes(payload.payload))))
      expect(hex(payload.hash!.contentHash), payload.key).toBe(hex(await lockContentHash(blake3(plain[i]), fileKey, payload.iv)))
    }
  })

  it('makes a new key and a new unique id for every contract', async () => {
    const one = await signedAndStored()
    const other = await signedAndStored()

    expect(hex(one.uploads[0].fileKey)).not.toBe(hex(other.uploads[0].fileKey))
    const [oneId, otherId] = [one, other].map(({ uploads }) => uploads[0].metadata.appData.uniqueId)
    expect(oneId).toMatch(/^[0-9a-f-]{36}$/)
    expect(oneId).not.toBe(otherId)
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

    const signing = signAndSend(newContract(), identity, { ...signer, sign: another.sign }, async () => void stored++)

    await expect(signing).rejects.toThrow("Not the signature of frodo.dotyou.cloud's key over the bytes to sign")
    expect(stored).toBe(0)
  })

  it('fails when the identity does not take the files', async () => {
    const signer = await signerWithANewKey(identity)

    const signing = signAndSend(newContract(), identity, signer, () => Promise.reject(new Error('refused')))

    await expect(signing).rejects.toThrow('refused')
  })

  it('hands the key that signs the bytes to sign and nothing of the files', async () => {
    const signer = await signerWithANewKey(identity)
    const seen: Uint8Array[] = []

    await signAndSend(
      newContract(),
      identity,
      { ...signer, sign: (bytes) => (seen.push(bytes), signer.sign(bytes)) },
      async () => {},
    )

    expect(seen.length).toBe(1)
    expect(new TextDecoder().decode(seen[0])).not.toContain('second breakfast')
  })

  it('holds the message beside the envelope, not in it: it is not signed', async () => {
    const { signed, uploads } = await signedAndStored()

    expect(JSON.parse(uploads[0].metadata.appData.content!)).toMatchObject({ message: 'Please sign before Friday.', signed: [identity] })
    expect(envelopeAsJson(signed)).not.toContain('Friday')
  })

  it('says which contract it replaces beside the envelope too', async () => {
    const replaces = { id: 'an-old-unique-id', title: 'The first try' }
    const { signed, uploads } = await signedIntoAStore({ replaces })

    expect(JSON.parse(uploads[0].metadata.appData.content!).replaces).toEqual(replaces)
    expect(envelopeAsJson(signed)).not.toContain('The first try')
  })

  it('has no deadline in the envelope when it has none', async () => {
    const { signed, uploads } = await signedIntoAStore({ deadline: undefined })

    expect(signed.Envelope.AdditionalInfo).toEqual({ title: 'A contract with Sam', organizer: identity })
    expect(JSON.parse(uploads[0].metadata.appData.content!)).not.toHaveProperty('deadline')
  })

  it('carries no signature when the organizer does not sign, and names the organizer all the same', async () => {
    const uploads: ContractUpload[] = []
    const steps: string[] = []

    await signAndSend(newContract({ signers: [sam] }), identity, undefined, async (upload) => void uploads.push(upload), (step) => steps.push(step.is))

    const { Envelope: envelope, Signatures: signatures } = await envelopeOf(uploads[0])
    expect(signatures).toEqual([])
    expect(envelope.Signers).toEqual([sam])
    expect(envelope.AdditionalInfo).toMatchObject({ organizer: identity })
    expect(JSON.parse(uploads[0].metadata.appData.content!).signed).toEqual([])
    expect(steps).toEqual(['encrypting', 'encrypting', 'storing'])
  })
})
