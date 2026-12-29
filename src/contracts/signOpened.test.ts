import { describe, expect, it } from 'vitest'
import { checkIntact, contentFromBytes, createEnvelope } from '../envelope'
import { signerWithANewKey, utf8 } from '../envelope/testSupport'
import type { Documents } from '../files/documentsFile'
import type { ContractReader } from '../files/readPayload'
import { annex, identity, merry, sam, storedLengthOf } from '../files/testSupport'
import { signOpened } from './signOpened'

const lease = utf8('The lease.\n')

// Frodo's contract of two files as Sam has it opened: he did not sign it himself
async function opened(names = ['lease.txt', 'annex.txt']) {
  const contents = [await contentFromBytes(names[0], lease), await contentFromBytes(names[1], annex)]
  const envelope = createEnvelope({ type: 'contract', contents, signers: [sam, merry], additionalInfo: { title: 'A', organizer: identity } })
  const stored = new Map([
    ['file0001', lease],
    ['file0002', annex],
  ])
  const documents: Documents = {
    fileId: 'the-documents',
    header: { fileMetadata: {}, sharedSecretEncryptedKeyHeader: undefined },
    files: ['lease.txt', 'annex.txt'].map((name, i) => {
      const key = `file000${i + 1}`
      return { key, name, size: 1, type: 'text/plain', storedLength: storedLengthOf(stored.get(key)!.length) }
    }),
  }
  const read: string[] = []
  const reader: ContractReader = {
    envelope: () => Promise.reject(new Error('the envelope on the screen is signed, not another one')),
    rangeOf: (key) => async (start, end) => {
      read.push(key)
      return stored.get(key)!.slice(start, end)
    },
  }
  return { documents, envelope, reader, stored, read }
}

describe('signing an opened contract', () => {
  it('reads every file, and signs the envelope that is shown when each is what it holds', async () => {
    const { documents, envelope, reader, read } = await opened()

    const signed = await signOpened({ envelope, documents }, reader, await signerWithANewKey(sam))

    expect(read).toEqual(['file0001', 'file0002'])
    expect(signed.Envelope).toEqual(envelope.Envelope)
    expect(signed.Signatures.map((signature) => signature.Identity)).toEqual([sam])
    expect((await checkIntact(signed)).intact).toBe(true)
  })

  it.each<[string, (made: Awaited<ReturnType<typeof opened>>) => void, string]>([
    ['one byte is another', ({ stored }) => stored.set('file0002', annex.with(3, 0)), 'The file annex.txt is not the one the contract names.'],
    ['a file did not come', ({ documents }) => documents.files.pop(), 'The contract names the file annex.txt, which did not come with it.'],
    [
      'a file came that the envelope does not hold',
      ({ documents }) => documents.files.push({ ...documents.files[0], name: 'more.txt' }),
      'The file more.txt is not the one the contract names.',
    ],
  ])('signs nothing when %s, and says which file', async (_, change, words) => {
    const made = await opened()
    change(made)
    let asked = 0
    const signer = await signerWithANewKey(sam)

    const signing = signOpened(made, made.reader, { ...signer, sign: (bytes) => (asked++, signer.sign(bytes)) })

    await expect(signing).rejects.toThrow(words)
    expect(asked, 'the key signed nothing').toBe(0)
  })

  it('reads nothing when one of the files did not come, whichever', async () => {
    const { documents, envelope, reader, read } = await opened()
    documents.files.pop()

    await expect(signOpened({ envelope, documents }, reader, await signerWithANewKey(sam))).rejects.toThrow('annex.txt, which did not come with it')
    expect(read).toEqual([])
  })

  it('reads nothing more after the first file that is another', async () => {
    const { documents, envelope, reader, stored, read } = await opened()
    stored.set('file0001', lease.with(3, 0))

    await expect(signOpened({ envelope, documents }, reader, await signerWithANewKey(sam))).rejects.toThrow('The file lease.txt is not the one')
    expect(read).toEqual(['file0001'])
  })

  it('signs nothing while the documents are still on their way', async () => {
    const { envelope, reader, read } = await opened()

    await expect(signOpened({ envelope }, reader, await signerWithANewKey(sam))).rejects.toThrow('The documents are still on their way.')
    expect(read).toEqual([])
  })

  it('signs nothing when the envelope holds a second file of the same name: the screen shows one', async () => {
    const { documents, envelope, reader } = await opened(['lease.txt', 'lease.txt'])
    documents.files.pop()

    const signing = signOpened({ envelope, documents }, reader, await signerWithANewKey(sam))

    await expect(signing).rejects.toThrow('The contract names the file lease.txt, which did not come with it.')
  })

  it('fails when a file cannot be read: that is no answer about it', async () => {
    const { documents, envelope, reader } = await opened()

    const signing = signOpened({ envelope, documents }, { ...reader, rangeOf: () => () => Promise.reject(new Error('Nothing')) }, await signerWithANewKey(sam))

    await expect(signing).rejects.toThrow('Nothing')
  })
})
