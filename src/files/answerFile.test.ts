import type { HomebaseFile } from '@homebase-id/js-lib/core'
import { describe, expect, it } from 'vitest'
import type { Envelope, EnvelopeSignature } from '../envelope'
import { answerOf, answerUpload, isAnswerTo, lastAnswerOf, signedBy, type Answer } from './answerFile'
import type { Contract } from './contractFile'
import { identity, sam } from './testSupport'

const contractId = '0f2a9c1e-5b7d-4e8a-9c3b-1d2e3f4a5b6c'
const theContract = { uniqueId: contractId, from: identity } as Contract

describe('an answer as it is sent', () => {
  it("has a file type and a unique id of its own, the contract's id as its group, and is encrypted for the owner of a copy alone", () => {
    const { metadata: one, payloads } = answerUpload(contractId, { answer: 'declined', note: 'Not this year.' })
    const { metadata: other } = answerUpload(contractId, { answer: 'declined' })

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

  it('holds the signature, and what it is over, as the envelope format has them', () => {
    const signature = { Identity: sam, Signature: 'abc' } as EnvelopeSignature
    const envelope = { EnvelopeType: 'contract' } as Envelope

    expect(JSON.parse(answerUpload(contractId, { answer: 'signed', envelope, signature }).metadata.appData.content!)).toEqual({ answer: 'signed', envelope, signature })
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
    expect(answerOf(stored('{"answer":"signed","envelope":{"b":2},"signature":{"a":1}}'))).toMatchObject({ answer: 'signed', envelope: { b: 2 }, signature: { a: 1 } })
  })

  it.each([
    ['its content is not JSON', stored('not json')],
    ['it says neither signed, declined nor rejected', stored('null')],
    ['it says neither signed, declined nor rejected', stored('{"answer":"maybe"}')],
    ['its note is not text', stored('{"answer":"declined","note":{}}')],
    ['it says signed, and holds no signature', stored('{"answer":"signed"}')],
    ['it says signed, and holds no signature', stored('{"answer":"signed","signature":null}')],
    ['it says signed, and holds no signature', stored('{"answer":"signed","signature":"abc"}')],
    ['it says signed, and not what', stored('{"answer":"signed","signature":{}}')],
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
  const signed = (fileId: string, change: Partial<Answer> = {}): Answer => ({ fileId, created: 1, from: sam, contractId, answer: 'signed', envelope: { of: fileId, AdditionalInfo: { organizer: identity } }, signature: { by: sam }, ...change })

  it('is by their own last answer that says signed, and by nobody else\'s', () => {
    const answers = [signed('first'), signed('last', { created: 2 }), signed('declined', { created: 3, answer: 'declined' }), signed('of Merry', { created: 4, from: 'merry.dotyou.cloud' })]

    expect(signedBy(sam, theContract, answers)).toEqual({ Envelope: { of: 'last', AdditionalInfo: { organizer: identity } }, Signatures: [{ by: sam }], NotariusPublicus: [] })
    expect(signedBy(sam, { ...theContract, uniqueId: crypto.randomUUID() }, answers)).toBeUndefined()
    expect(signedBy(sam, { ...theContract, from: 'merry.dotyou.cloud' }, answers), 'one of the same id that Merry sent').toBeUndefined()
    expect(signedBy(identity, theContract, answers)).toBeUndefined()
  })
})
