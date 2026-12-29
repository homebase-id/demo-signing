import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { identity, merry, sam, storedContract } from '../files/testSupport'
import { AboutContract } from './AboutContract'
import { ContractList } from './ContractList'
import { timeInWords } from './deadline'
import type { OpenedContract } from './openContract'
import { standingOf } from './standing'
import { WhatIsSigned } from './WhatIsSigned'

// What the screens say, of a contract of Frodo's with Sam and Merry, as Sam has it

const textOf = (markup: string) => markup.replace(/<[^>]+>/g, ' ').replaceAll('&#x27;', "'").replace(/\s+/g, ' ')
const never = () => {}
const signers = [identity, sam, merry]
const deadline = '2026-12-31T22:59:59Z'

const pane = (change: Partial<OpenedContract> = {}) => {
  const signatures = { [identity]: 'theirs' as const }
  const contract = storedContract({ signers, message: 'You will get 100 pieces of gold.', signed: [identity] })
  const known = { uniqueId: 'a', from: identity, signers, signed: [identity], signatures, deadline }
  const opened: OpenedContract = {
    known,
    title: 'A contract with Sam',
    deadline,
    signers: [{ identity, signedAt: '2026-12-29T12:00:00Z', signature: 'theirs' }, { identity: sam }, { identity: merry }],
    files: [],
    ...change,
  }
  const props = { contract, opened, identity: sam, standing: standingOf(known, sam), notSentTo: [], onDownload: never, onSignInEnded: never }
  return textOf(renderToStaticMarkup(createElement(AboutContract, props)))
}

describe('what an opened contract says beside its documents', () => {
  it('has what is signed above what is not: the message, which nobody signs, is under the signers', () => {
    const content = { Name: 'lease.pdf' } as OpenedContract['files'][number]['content']
    const says = pane({ files: [{ key: 'a', name: 'lease.pdf', size: 1, content, isAnother: false }] })
    const at = ['A contract with Sam', 'Deadline', 'Who signs', 'Documents', 'Message', 'You will get 100 pieces of gold.'].map((text) => says.indexOf(text))

    expect(at).not.toContain(-1)
    expect(at).toEqual(at.toSorted((a, b) => a - b))
  })

  it('says whose clock the time of a signature is by, and of one that cannot be right that it is not', () => {
    const time = '2199-12-02T10:00:00Z'
    const says = pane({ signers: [{ identity, signedAt: time, isTimeWrong: true, signature: 'theirs' }, { identity: sam }, { identity: merry }] })

    expect(says).toContain(`Signed ${timeInWords(time)}, a time that can't be right`)
    expect(says.match(/by their own clock/g)).toHaveLength(1)
    expect(pane()).not.toContain("can't be right")
  })
})

describe('the question before a signature', () => {
  it('names all that is signed beside the title: the deadline, every signer and how many documents', () => {
    const says = textOf(renderToStaticMarkup(createElement(WhatIsSigned, { deadline, signers, documents: 3 })))

    for (const one of [...signers, timeInWords(deadline), 'Documents: 3']) expect(says).toContain(one)
  })
})

describe('the list', () => {
  const listed = (reader: string, from: string) => {
    const contracts = [storedContract({ from, signers, signed: signers })]
    return renderToStaticMarkup(createElement(ContractList, { contracts, answers: [], identity: reader, problemOf: () => undefined }))
  }

  // Frodo wrote it so, and nobody but him signed
  it('says of somebody else’s contract how many signed, as their word, and of nobody by their picture; the reader did not, and reviews it', () => {
    const markup = listed(sam, identity)

    expect(textOf(markup)).toContain(`3 of 3 signed, says ${identity}`)
    expect(markup).not.toMatch(/class="mark"|: signed"|Review and sign/)
    expect(textOf(markup)).toMatch(/Waiting for you .* says that you signed it, and you have not .* Review /)
  })

  it('says of their own that everybody signed, with a tick on each', () => {
    const markup = listed(identity, identity)

    expect(textOf(markup)).toContain('Signed by everybody')
    expect(markup.match(/: signed"/g)).toHaveLength(3)
  })
})
