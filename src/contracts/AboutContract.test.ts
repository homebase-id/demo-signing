import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { SignedEnvelope } from '../envelope'
import type { Answer } from '../files/answerFile'
import type { Contract } from '../files/contractFile'
import { identity, merry, sam, storedContract } from '../files/testSupport'
import { linkTo } from '../usePage'
import { AboutContract } from './AboutContract'
import { versionOf } from './checkContracts'
import { ContractList } from './ContractList'
import { timeInWords } from './deadline'
import type { Deliveries, Delivery } from './delivery'
import type { OpenedContract } from './openContract'
import { takesEffect } from './signAndSend'
import { standingOf } from './standing'
import type { OfTheAnswers } from './takeAnswersIn'
import { WhatIsSigned } from './WhatIsSigned'

// What the screens say, of a contract of Frodo's with Sam and Merry, as Sam has it

const textOf = (markup: string) => markup.replace(/<[^>]+>/g, ' ').replaceAll('&#x27;', "'").replace(/\s+/g, ' ')
const never = () => {}
const signers = [identity, sam, merry]
const deadline = '2026-12-31T22:59:59Z'

const pane = (change: Partial<OpenedContract> = {}, reader = sam, ofTheAnswers?: OfTheAnswers, deliveries?: Delivery[]) => {
  const signatures = { [identity]: 'theirs' as const }
  const contract = storedContract({ signers, message: 'What the list says', signed: [identity] })
  const known = { uniqueId: 'a', from: identity, signers, signed: [identity], signatures, deadline }
  const opened: OpenedContract = {
    known,
    message: '',
    title: 'A contract with Sam',
    deadline,
    signers: [{ identity, signedAt: '2026-12-29T12:00:00Z', signature: 'theirs' }, { identity: sam }, { identity: merry }],
    files: [],
    ...change,
  }
  const props = { contract, opened, identity: reader, standing: standingOf(known, reader), ofTheAnswers, deliveries, onDownload: never, onSignInEnded: never }
  return textOf(renderToStaticMarkup(createElement(AboutContract, props)))
}

describe('what an opened contract says beside its documents', () => {
  it('has what is signed above what is not: the message, which nobody signs, is under the signers', () => {
    const content = { Name: 'lease.pdf' } as OpenedContract['files'][number]['content']
    const says = pane({ message: 'You will get 100 pieces of gold.', files: [{ key: 'a', name: 'lease.pdf', size: 1, content, isAnother: false }] })
    const at = ['A contract with Sam', 'Deadline', 'Who signs', 'Documents', 'Message', 'You will get 100 pieces of gold.'].map((text) => says.indexOf(text))

    expect(at).not.toContain(-1)
    expect(at).toEqual(at.toSorted((a, b) => a - b))
  })

  it('says to the organizer who withdrew too late, with the note, and that nothing changes', () => {
    const says = pane({}, identity, { unusable: [], tooLate: [{ from: sam, note: 'I found another boat.' }] })

    expect(says).toContain('sam.dotyou.cloud withdrew the signature too late: the contract was closed by then, and nothing of it changes. I found another boat.')
  })

  it('says of what the reader sent that it is on its way, and what did not arrive and why, until it has', () => {
    expect(pane({}, identity)).not.toMatch(/way|elivered/)
    const to = { [sam]: undefined, [merry]: 'they do not have the app any more' }
    expect(pane({}, identity, undefined, [{ to }])).toContain('On its way to sam.dotyou.cloud Not delivered to merry.dotyou.cloud: they do not have the app any more')
    expect(pane({}, sam, undefined, [{ answer: 'signed', to: { [identity]: undefined } }])).toContain('Your signature is on its way to frodo.dotyou.cloud')
  })

  it('says of an answer that changed nothing that it was deleted, and why', () => {
    const unused = [{ fileId: 'a', from: sam, what: 'withdrawal' as const, reason: 'they signed after it' }]
    expect(pane({}, identity, { unusable: [], unused })).toContain('sam.dotyou.cloud sent a withdrawal that changed nothing, and it is deleted: they signed after it.')
  })

  it('says when it takes effect, but while the reader can sign: it stands beside that button then', () => {
    expect(pane()).not.toContain(takesEffect)
    expect(pane({}, identity)).toContain(takesEffect)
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
  it('names all that is signed beside the title: the deadline, every signer, how many documents and when it takes effect', () => {
    const says = textOf(renderToStaticMarkup(createElement(WhatIsSigned, { deadline, signers, documents: 3 })))

    for (const one of [...signers, timeInWords(deadline), 'Documents: 3', takesEffect]) expect(says).toContain(one)
  })
})

describe('the list', () => {
  const listed = (reader: string, from: string, { opened, checking = false, answers = [], change = {}, deliveries = new Map() }: { deliveries?: Deliveries; opened?: Partial<OpenedContract>; checking?: boolean; answers?: Answer[]; change?: Partial<Contract> } = {}) => {
    const contract = storedContract({ from, signers, signed: signers, ...change })
    const checked = new Map(opened ? [[versionOf(contract, reader, answers), opened as OpenedContract]] : [])
    return renderToStaticMarkup(createElement(ContractList, { contracts: [contract], answers, identity: reader, checked, checking, problemOf: () => undefined, deliveries, onForget: never, onSignOut: never }))
  }
  const by = (signatures: NonNullable<OpenedContract['known']['signatures']>) => ({ known: { uniqueId: 'a-unique-id', from: identity, signers, signed: Object.keys(signatures), signatures } })
  const rejection = (title: string, change: Partial<Answer> = {}): Answer => {
    const rejected = { reason: 'signature' as const, title, organizer: identity }
    return { fileId: title, created: 1, from: sam, contractId: `id of ${title}`, answer: 'rejected', rejected, ...change }
  }

  // Frodo wrote that all three did, and nobody but him signed
  it('says of nobody that they signed somebody else’s contract before that is checked, and then who did', () => {
    for (const [checking, words] of [[true, 'Checking…'], [false, 'Could not be checked now']] as const) {
      const markup = listed(sam, identity, { checking })
      expect(textOf(markup)).toMatch(new RegExp(`Waiting for you .* ${words}`))
      expect(markup, 'nor who is on it: that is not signed either').not.toMatch(/signer-picture|: signed"|of 3 signed/)
    }

    const markup = listed(sam, identity, { opened: by({ [identity]: 'theirs' }) })
    expect(textOf(markup)).toContain('1 of 3 signed')
    expect(markup.match(/: signed"/g)).toHaveLength(1)
    const without = listed(sam, identity, { opened: by({ [identity]: 'theirs', [merry]: 'not checked' }) })
    expect(textOf(without)).toContain('1 of 3 signed, and not every signature could be checked now')
    expect([...without.matchAll(/: (has not signed|the signature is not checked)"/g)].map((one) => one[1])).toEqual(['has not signed', 'the signature is not checked'])
  })

  it('says what did not arrive, and nothing of what is on its way, also of an answer that says that a contract was rejected', () => {
    const gone = 'they do not have the app any more'
    const says = textOf(listed(identity, identity, { deliveries: new Map([['a-file-id', [{ to: { [sam]: undefined, [merry]: gone } }]]]) }))
    expect(says).toContain(`Not delivered to merry.dotyou.cloud: ${gone}`)
    expect(says).not.toContain('On its way')
    const line = rejection('A lease')
    const deliveries: Deliveries = new Map([[line.fileId, [{ answer: 'rejected', to: { [identity]: gone } }]]])
    expect(textOf(listed(sam, identity, { answers: [line], deliveries }))).toContain(`Your answer was not delivered to frodo.dotyou.cloud: ${gone}`)
  })

  it('says that a signature shows when the organizer opens the app only when it has arrived there', () => {
    const answers: Answer[] = [{ fileId: 'a', created: 1, from: sam, contractId: 'a-unique-id', answer: 'signed', signed: { Envelope: { AdditionalInfo: { organizer: identity } }, Signatures: [] } as unknown as SignedEnvelope }]
    const says = (to?: Delivery['to']) => textOf(listed(sam, identity, { opened: { ...by({ [identity]: 'theirs' }), title: 'A lease' }, answers, deliveries: new Map(to ? [['a-file-id', [{ answer: 'signed', to }]]] : []) }))
    const isThere = 'It shows when frodo.dotyou.cloud opens this app'
    expect(says({})).toContain(isThere)
    expect(says({ [identity]: undefined })).toContain('Your signature is on its way to frodo.dotyou.cloud')
    expect(says({ [identity]: 'why' })).toContain('You signed Your signature was not delivered to frodo.dotyou.cloud: why')
    for (const to of [{ [identity]: undefined }, { [identity]: 'why' }, undefined]) expect(says(to)).not.toContain(isThere)
  })

  it('says of one that fails a check that it is being rejected, as long as it is there, and lets it be opened; not of one the reader signed', () => {
    const opened = { ...by({ [identity]: 'theirs' }), title: 'A lease', fails: 'document' as const, notTrusted: 'A document is another.' }
    const signed: Answer = { fileId: 'a', created: 1, from: sam, contractId: 'a-unique-id', answer: 'signed', signed: { Envelope: { AdditionalInfo: { organizer: identity } }, Signatures: [] } as unknown as SignedEnvelope }

    const markup = listed(sam, identity, { opened })
    expect(textOf(markup)).toMatch(/^[^]*Done A lease From frodo\.dotyou\.cloud Is being rejected: a document that came is not the one it names $/)
    expect(textOf(markup), 'nor who signed it').not.toMatch(/Waiting|signed/)
    expect(markup).toContain(`href="${linkTo.contract({ from: identity, uniqueId: 'a-unique-id' })}"`)
    expect(textOf(listed(sam, identity, { opened, answers: [signed] }))).toMatch(/A lease .* Do not trust this contract\. A document is another\./)
  })

  it('says of one that its organizer removed or changed what they did and that it is what the reader signed, under Done and with no warning', () => {
    const { known } = by({ [identity]: 'theirs', [sam]: 'theirs' })
    for (const [organizerDid, words] of [['removed', 'removed this contract'], ['changed', 'changed this contract after you signed it']] as const) {
      const markup = listed(sam, identity, { opened: { known: { ...known, organizerDid }, title: 'A lease' } })
      expect(textOf(markup)).toMatch(new RegExp(`Done A lease .* 2 of 3 signed .*frodo\\.dotyou\\.cloud ${words}\\. This is what you signed\\.`))
      expect(textOf(markup)).not.toMatch(/Do not trust|Waiting/)
      expect(markup).not.toContain('class="row-note bad"')
    }
  })

  it('says to who withdrew that they did, also of one that its organizer removed after it', () => {
    const { known } = by({ [identity]: 'theirs', [sam]: 'theirs' })
    const withdrew: Answer = { fileId: 'a', created: 1, from: sam, contractId: 'a-unique-id', answer: 'withdrawn' }
    for (const change of [{}, { organizerDid: 'removed' as const }])
      expect(textOf(listed(sam, identity, { opened: { known: { ...known, ...change }, title: 'A lease' }, answers: [withdrew] })), JSON.stringify(change)).toContain('You withdrew your signature')
  })

  // The words beside the envelope say otherwise: a title and a deadline that nobody signed
  it('has the title of somebody else’s contract until it is checked, and then the title and the deadline that are signed', () => {
    const past = '2020-01-01T10:00:00Z'
    const before = textOf(listed(sam, identity, { checking: true, change: { deadline: past } }))
    expect(before).toContain('A contract with Sam')
    expect(before).not.toMatch(/Overdue|left|2020/)

    const of = by({ [identity]: 'theirs' })
    const after = textOf(listed(sam, identity, { change: { deadline: past }, opened: { known: { ...of.known, deadline: '2199-01-01T10:00:00Z' }, title: 'A lease' } }))
    expect(after).toContain('A lease')
    expect(after).toContain('2199')
    expect(after).not.toMatch(/A contract with Sam|Overdue|2020/)
    expect(textOf(listed(sam, identity, { opened: { known: { ...of.known, deadline: past }, title: 'A lease' } }))).toContain('Overdue')
    expect(textOf(listed(identity, identity, { change: { deadline: past, signed: [] } })), 'and of the reader’s own what they wrote').toContain('Overdue')
  })

  it('says of nobody that they signed one of which nothing can be read', () => {
    const own = textOf(listed(identity, identity, { change: { signers: [], signed: [], unreadable: { fails: 'broken', why: 'Its content is broken.' } } }))

    expect(own).toContain('Do not trust this contract. Its content is broken.')
    expect(own).not.toMatch(/Signed|signed/)
  })

  it('has one line under Done for each that was rejected: from whom, and why; it cannot be opened, and can be taken away', () => {
    const answers = [rejection('A lease'), rejection('A lease', { fileId: 'of another tab' }), rejection('A boat'), rejection("Merry's", { from: merry })]
    const markup = listed(sam, identity, { answers })

    expect(textOf(markup)).toMatch(/Done A lease From frodo\.dotyou\.cloud Rejected, and removed: a signature in it does not hold, or is by somebody who does not sign it .*A boat/)
    expect(markup.match(/Rejected, and removed/g)).toHaveLength(2)
    expect(markup.split('Done')[1]).not.toContain('<a ')
    expect(markup.match(/aria-label="Remove A (lease|boat) from the list"/g)).toHaveLength(2)
  })

  it('has no such line while the contract is there: it was not removed yet, or a good one came after it', () => {
    expect(listed(sam, identity, { answers: [rejection('A contract with Sam', { contractId: 'a-unique-id' })] })).not.toContain('Rejected')
  })

  it('says of one that this browser cannot open whom it is from, and to sign out and in again, and nothing else', () => {
    const locked = { isLocked: true as const, title: `A contract from ${identity} that this browser can't open`, signers: [], signed: [] }
    const signed: Answer = { fileId: 'a', created: 1, from: sam, contractId: 'a-unique-id', answer: 'signed' }

    for (const answers of [[], [signed]]) expect(textOf(listed(sam, identity, { change: locked, answers }))).toMatch(/Can't be opened now A contract from frodo\.dotyou\.cloud that this browser can't open Sign out and in again $/)
  })

  it('marks the one contract of which the reader cannot read what they kept, also when its organizer took it away', () => {
    const signed: Answer = { fileId: 'a', created: 1, from: sam, contractId: 'a-unique-id', answer: 'signed' }
    const words = "You signed this. What you kept of it can't be read now."

    const markup = listed(sam, identity, { opened: by({ [identity]: 'theirs' }), answers: [signed] })
    expect(textOf(markup)).toContain(words)
    expect(markup).not.toContain('Review and sign')
    const gone = textOf(listed(sam, identity, { answers: [{ ...signed, contractId: 'another-id' }] }))
    expect(gone).toContain(`A contract that you signed ${words}`)
  })

  it('says of who has to sign again that they do, counts without them, and warns of nothing', () => {
    const { known } = by({ [identity]: 'theirs', [sam]: 'theirs', [merry]: 'another key' })
    const markup = listed(sam, identity, { opened: { known: { ...known, signed: [identity, sam] } } })

    expect(textOf(markup)).toMatch(/Waiting for others .* 2 of 3 signed/)
    expect(markup).toContain('merry.dotyou.cloud: signed with a key they do not publish now')
    expect(markup).not.toMatch(/row-note bad|Do not trust/)
    expect(textOf(listed(identity, identity, { change: { signed: [identity, sam] }, opened: { known: { ...known, signed: [identity] , signatures: { [identity]: 'theirs', [sam]: 'another key' } } } })), 'also of a contract of their own').toContain('1 of 3 signed')
  })

  it('asks the reader to sign again when it is their key that changed', () => {
    const { known } = by({ [identity]: 'theirs', [sam]: 'another key' })
    const signed: Answer = { fileId: 'a', created: 1, from: sam, contractId: 'a-unique-id', answer: 'signed', signed: { Envelope: { AdditionalInfo: { organizer: identity } }, Signatures: [] } as unknown as SignedEnvelope }

    const says = textOf(listed(sam, identity, { opened: { known: { ...known, signed: [identity], isAnswerOld: true } }, answers: [signed] }))

    expect(says).toMatch(/Waiting for you .* 1 of 3 signed Your signing key has changed, so your signature no longer counts\. .*Review and sign/)
  })

  it('says to everybody who withdrew, and to the reader that they did', () => {
    const withdrawn = { [merry]: '2026-12-29T12:00:00Z' }
    const { known } = by({ [identity]: 'theirs', [sam]: 'theirs' })
    const markup = listed(sam, identity, { opened: { known: { ...known, withdrawn } } })
    expect(textOf(markup)).toMatch(/Waiting for others .* 2 of 3 signed merry\.dotyou\.cloud withdrew their signature/)
    expect(markup).toContain('merry.dotyou.cloud: withdrew')

    const withdrew: Answer = { fileId: 'a', created: 1, from: sam, contractId: 'a-unique-id', answer: 'withdrawn' }
    expect(textOf(listed(sam, identity, { opened: by({ [identity]: 'theirs', [sam]: 'theirs' }), answers: [withdrew] }))).toMatch(/Waiting for others .* 1 of 3 signed You withdrew your signature/)
  })

  it('says to the organizer whose app rejected it, and why', () => {
    const answers = [rejection('A contract with Sam', { contractId: 'a-unique-id' })]
    const contract = storedContract({ signers, signed: [identity] })
    const markup = renderToStaticMarkup(createElement(ContractList, { contracts: [contract], answers, identity, checked: new Map(), checking: false, problemOf: () => undefined, deliveries: new Map(), onForget: never, onSignOut: never }))

    expect(textOf(markup)).toMatch(/The app of sam\.dotyou\.cloud rejected it: a signature in it does not hold/)
  })

  it('says of their own that everybody signed only once it was checked, as it may be closed: then that it waits for them to close it', () => {
    expect(textOf(listed(identity, identity, { checking: true }))).toMatch(/Waiting for others .* Checking…/)

    const all = by({ [identity]: 'theirs', [sam]: 'theirs', [merry]: 'theirs' })
    const markup = listed(identity, identity, { opened: all })
    expect(textOf(markup)).toMatch(/Waiting for you .* Not in effect: everyone has signed, waiting for you to close it Close the contract: it takes effect then.* Review and close/)
    expect(markup.match(/: signed"/g)).toHaveLength(3)
    expect(textOf(listed(sam, identity, { opened: all }))).toMatch(/Waiting for others .* everyone has signed, waiting for frodo\.dotyou\.cloud to close it/)
  })

  it('has one that is closed under Done, in effect, also for who withdrew too late', () => {
    const { known } = by({ [identity]: 'theirs', [sam]: 'theirs', [merry]: 'theirs' })
    const opened = { known: { ...known, closed: { time: '2020-12-29T12:00:00Z', is: 'theirs' as const } }, title: 'A lease' }
    const withdrew: Answer = { fileId: 'a', created: 1, from: sam, contractId: 'a-unique-id', answer: 'withdrawn' }

    for (const reader of [identity, sam]) expect(textOf(listed(reader, identity, { opened })), reader).toMatch(/Done A .* In effect: signed by everyone, closed by frodo\.dotyou\.cloud on [^.]*2020 $/)
    expect(textOf(listed(sam, identity, { opened, answers: [withdrew] }))).toMatch(/In effect: .* You withdrew your signature, and it was closed all the same $/)
  })
})
