import { describe, expect, it } from 'vitest'
import { contentFromBytes, createEnvelope } from '../envelope'
import { utf8 } from '../envelope/testSupport'
import type { Documents } from '../files/documentsFile'
import type { ContractReader } from '../files/readPayload'
import { annex, identity, merry, sam, storedContract, storedLengthOf } from '../files/testSupport'
import { openContract, withDocuments } from './openContract'
import { readyToSign } from './readyToSign'
import { takesEffect } from './signAndSend'

const lease = utf8('The lease.\n')

// Frodo's contract of two files as Sam has it opened: he did not sign it himself
async function opened(change: { signers?: string[]; came?: boolean } = {}) {
  const contents = [await contentFromBytes('lease.txt', lease), await contentFromBytes('annex.txt', annex)]
  const additionalInfo = { title: 'A', organizer: identity, contractId: 'a-unique-id', takesEffect }
  const envelope = createEnvelope({ type: 'contract', contents, signers: change.signers ?? [sam, merry], additionalInfo })
  const stored = new Map([
    ['file0001', lease],
    ['file0002', annex],
  ])
  const documents: Documents = {
    fileId: 'the-documents',
    versionTag: 'one',
    header: { fileMetadata: {}, sharedSecretEncryptedKeyHeader: undefined },
    stored: [...stored].map(([key, bytes]) => ({ key, storedLength: storedLengthOf(bytes.length) })),
  }
  const read: string[] = []
  const reader: ContractReader = {
    envelope: async () => utf8(JSON.stringify(envelope)),
    rangeOf: (key) => async (start, end) => {
      read.push(key)
      return stored.get(key)!.slice(start, end)
    },
  }
  const contract = withDocuments(await openContract(storedContract(), reader, sam), change.came === false ? undefined : documents)
  return { contract, envelope, reader, stored, read }
}

describe('a contract that is about to be signed', () => {
  it('has every document read, and gives the envelope that is shown when each is what it holds', async () => {
    const { contract, envelope, reader, read } = await opened()

    expect(await readyToSign(contract, reader)).toEqual(envelope)
    expect(read).toEqual(['file0001', 'file0002'])
  })

  it.each(['file0001', 'file0002'])('is not when one byte of a document is another, and nothing more is read after it: %s', async (key) => {
    const { contract, reader, stored, read } = await opened()
    stored.set(key, stored.get(key)!.with(3, 0))

    await expect(readyToSign(contract, reader)).rejects.toThrow(/^The file (lease|annex)\.txt is not the one the contract names\.$/)
    expect(read.at(-1)).toBe(key)
  })

  it.each<[string, Parameters<typeof opened>[0], string]>([
    ['its documents are still on their way', { came: false }, 'The documents are still on their way.'],
    ['it fails a check', { signers: [merry] }, 'It was sent to you, and you are not on its list of signers.'],
  ])('is not, and nothing is read, when %s', async (_, change, words) => {
    const { contract, reader, read } = await opened(change)

    await expect(readyToSign(contract, reader)).rejects.toThrow(words)
    expect(read).toEqual([])
  })

  it('fails when a file cannot be read: that is no answer about it', async () => {
    const { contract, reader } = await opened()

    await expect(readyToSign(contract, { ...reader, rangeOf: () => () => Promise.reject(new Error('Nothing')) })).rejects.toThrow('Nothing')
  })
})
