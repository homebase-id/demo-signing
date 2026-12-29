import type { HomebaseFile } from '@homebase-id/js-lib/core'
import { describe, expect, it } from 'vitest'
import { contentFromBytes, createEnvelope, readSignedEnvelope, signEnvelope, type SignedEnvelope } from '../envelope'
import { signerWithANewKey } from '../envelope/testSupport'
import { answerOf, answerUpload, isAnswerTo, lastAnswerOf, signedBy, withdrawnBy, type Answer } from './answerFile'
import type { Contract } from './contractFile'
import { annex, identity, opened, sam } from './testSupport'

const contractId = '0f2a9c1e-5b7d-4e8a-9c3b-1d2e3f4a5b6c'
const theContract = { uniqueId: contractId, from: identity } as Contract

describe('an answer as it is sent', () => {
  it("has a file type and a unique id of its own, the contract's id as its group, and is encrypted for the owner of a copy alone", async () => {
    const { metadata: one, payloads } = await answerUpload(contractId, { answer: 'declined', note: 'Not this year.' })
    const { metadata: other } = await answerUpload(contractId, { answer: 'declined' })

    expect(one).toEqual({
      allowDistribution: true,
      isEncrypted: true,
      accessControlList: { requiredSecurityGroup: 'owner' },
      appData: { fileType: 4102, groupId: contractId, uniqueId: expect.stringMatching(/^[0-9a-f-]{36}$/), content: '{"answer":"declined","note":"Not this year."}' },
    })
    expect(payloads).toEqual([])
    expect(other.appData.content).toBe('{"answer":"declined"}')
    expect(other.appData.uniqueId).not.toBe(one.appData.uniqueId)
  })

  it('says the signature, and has the envelope with every signature on it as a payload with its hash', async () => {
    let envelope = createEnvelope({ type: 'contract', contents: [await contentFromBytes('annex.txt', annex)], signers: [identity, sam] })
    for (const signer of [identity, sam]) envelope = await signEnvelope(envelope, await signerWithANewKey(signer))
    const [, signature] = envelope.Signatures

    const { fileKey, metadata, payloads } = await answerUpload(contractId, { answer: 'signed', envelope, signature, message: 'Please sign.' })

    expect(JSON.parse(metadata.appData.content!)).toEqual({ answer: 'signed', signature, message: 'Please sign.' })
    expect(payloads).toMatchObject([{ key: 'envelope', skipEncryption: true, hash: { algorithm: 'blake3' } }])
    expect(await readSignedEnvelope(await opened(payloads[0], fileKey))).toEqual(envelope)
  })
})

describe('an answer read from the drive', () => {
  const stored = (content: string, change: object = {}) =>
    ({
      fileId: 'a-file-id',
      fileMetadata: { created: 7, senderOdinId: sam, appData: { content, groupId: contractId }, ...change },
    }) as unknown as HomebaseFile

  it('says who sent it, which contract it is about, and what it says', () => {
    expect(answerOf(stored('{"answer":"declined","note":"No."}'))).toEqual({
      fileId: 'a-file-id',
      created: 7,
      from: sam,
      contractId,
      answer: 'declined',
      note: 'No.',
    })
    expect(answerOf(stored('{"answer":"declined","note":"No\\u202E.\\nSorry"}')).note, 'nothing in it turns the text around it').toBe('No.\nSorry')
    expect(answerOf(stored('{"answer":"signed","signature":{"a":1}}', { payloads: [{ key: 'envelope' }] }))).toMatchObject({ answer: 'signed', signature: { a: 1 } })
  })

  it.each([
    ['its content is not JSON', stored('not json')],
    ['it says neither signed, declined, withdrawn nor rejected', stored('null')],
    ['it says neither signed, declined, withdrawn nor rejected', stored('{"answer":"maybe"}')],
    ['its message is not text', stored('{"answer":"signed","message":{}}')],
    ['its note is not text', stored('{"answer":"declined","note":{}}')],
    ['it says signed, and holds no signature', stored('{"answer":"signed"}')],
    ['it says signed, and holds no signature', stored('{"answer":"signed","signature":null}')],
    ['it says signed, and holds no signature', stored('{"answer":"signed","signature":"abc"}')],
    ['it says signed, and not what', stored('{"answer":"signed","signature":{}}')],
    ['it says withdrawn, and not what', stored('{"answer":"withdrawn"}')],
    // What others wrote is not repeated: a reason is one of this app's own
    ['its reason is none there is', stored('{"answer":"rejected","reason":"Frodo is a thief","title":"A","organizer":"frodo.dotyou.cloud"}')],
    ['its reason is none there is', stored('{"answer":"rejected","reason":"constructor","title":"A","organizer":"frodo.dotyou.cloud"}')],
    ['it does not say which contract was rejected', stored('{"answer":"rejected","reason":"broken","title":"A","organizer":"Frodo"}')],
    ['it does not say which contract it answers', stored('{"answer":"declined"}', { appData: { content: '{"answer":"declined"}' } })],
    ['it does not say who sent it', stored('{"answer":"declined"}', { senderOdinId: '' })],
  ])('is refused, and why is said, when %s', (why, file) => {
    expect(() => answerOf(file)).toThrow(`The file a-file-id is no answer: ${why}`)
  })
})

describe('a withdrawal', () => {
  const answers = (...says: Answer['answer'][]) => says.map((answer, i): Answer => ({ fileId: `${i}`, created: i, from: sam, contractId, answer }))

  it('is by what they signed or withdrew last, whatever they answered besides', () => {
    expect(withdrawnBy(sam, theContract, answers('signed', 'withdrawn'))?.fileId).toBe('1')
    expect(withdrawnBy(sam, theContract, answers('signed', 'withdrawn', 'declined'))?.fileId, 'in another tab').toBe('1')
    expect(withdrawnBy(sam, theContract, answers('signed', 'withdrawn', 'signed'))).toBeUndefined()
    expect(withdrawnBy(sam, theContract, answers('declined'))).toBeUndefined()
    expect(withdrawnBy(identity, theContract, answers('withdrawn')), "somebody else's").toBeUndefined()
  })
})

describe('the last answer of somebody', () => {
  const answer = (change: Partial<Answer>): Answer => ({ fileId: 'a', created: 1, from: sam, contractId, answer: 'declined', ...change })

  it('is the latest of theirs to that contract, in whatever order they are', () => {
    const [declined, signed] = [answer({}), answer({ created: 2, answer: 'signed' })]
    const others = [answer({ created: 9, from: identity }), answer({ created: 9, contractId: crypto.randomUUID() })]

    expect(lastAnswerOf(sam, theContract, [declined, signed, ...others])).toBe(signed)
    expect(lastAnswerOf(sam, theContract, [...others, signed, declined])).toBe(signed)
    expect(lastAnswerOf('merry.dotyou.cloud', theContract, [declined, ...others])).toBeUndefined()
  })

  it('goes by the id, however it is spelled', () => {
    expect(isAnswerTo(theContract, answer({ contractId: contractId.toUpperCase().replaceAll('-', '') }))).toBe(true)
  })
})

describe('what the reader signed', () => {
  const signed = (fileId: string, change: Partial<Answer> = {}): Answer => ({ fileId, created: 1, from: sam, contractId, answer: 'signed', signed: { Envelope: { of: fileId, AdditionalInfo: { organizer: identity } }, Signatures: [{ by: identity }, { by: sam }] } as unknown as SignedEnvelope, ...change })

  it('is by their own last answer that says signed, and by nobody else\'s', () => {
    const answers = [signed('first'), signed('last', { created: 2 }), signed('declined', { created: 3, answer: 'declined', signed: undefined }), signed('of Merry', { created: 4, from: 'merry.dotyou.cloud' })]

    expect(signedBy(sam, theContract, answers)).toBe(answers[1])
    expect(signedBy(sam, { ...theContract, uniqueId: crypto.randomUUID() }, answers)).toBeUndefined()
    expect(signedBy(sam, { ...theContract, from: 'merry.dotyou.cloud' }, answers), 'one of the same id that Merry sent').toBeUndefined()
    expect(signedBy(identity, theContract, answers)).toBeUndefined()
  })
})
