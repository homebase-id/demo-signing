import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { checkIntact, contentFromBytes, createEnvelope, signEnvelope, type SignedEnvelope, type Signer } from '../envelope'
import { signerWithANewKey, utf8 } from '../envelope/testSupport'
import type { Answer } from '../files/answerFile'
import type { Contract } from '../files/contractFile'
import { ContractChanged } from '../files/refusal'
import { identity, merry, sam } from '../files/testSupport'
import { takeAnswersIn, withUnused, type Steps } from './takeAnswersIn'
import { makeWithdrawal } from './withdrawal'

const pippin = 'pippin.dotyou.cloud'

let signers: Record<string, Signer>
beforeEach(async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  signers = Object.fromEntries(await Promise.all([identity, sam, merry, pippin].map(async (name) => [name, await signerWithANewKey(name)])))
})
afterEach(() => {
  vi.restoreAllMocks()
})

// Frodo's identity as far as taking answers in goes: his contracts, the answers left there, and what is done, in order
function frodos() {
  const envelopes = new Map<string, SignedEnvelope>()
  const contracts: Contract[] = []
  const answers: Answer[] = []
  const done: string[] = []
  const withdrawals = new Map<string, SignedEnvelope>()

  const contract = async (name: string, on = [identity, sam, merry], change: Partial<Contract> = {}) => {
    const contents = [await contentFromBytes('a.txt', utf8(name))]
    const envelope = createEnvelope({ type: 'contract', contents, signers: on, additionalInfo: { title: name, organizer: identity, contractId: `id-of-${name}` } })
    envelopes.set(name, on.includes(identity) ? await signEnvelope(envelope, signers[identity]) : envelope)
    contracts.push({ fileId: name, uniqueId: `id-of-${name}`, from: identity, signers: on, signed: on.includes(identity) ? [identity] : [], ...change } as Contract)
    return envelopes.get(name)!
  }
  // Signed as the signer's app does it: over the envelope, whatever signatures it had then
  const signatureOver = async (signed: SignedEnvelope, who: string, signer: Signer = signers[who]) =>
    (await signEnvelope(signed, signer)).Signatures.find((signature) => signature.Identity === who)!
  const answer = (name: string, from: string, signature: object | undefined, change: Partial<Answer> = {}) => {
    const created = answers.length + 1
    const kind = signature ? ('signed' as const) : ('declined' as const)
    answers.push({ fileId: `${from} ${created}`, created, from, contractId: `id-of-${name}`, answer: kind, signature, ...change })
  }
  // As the signer's app does it. The name is that of the contract it is sent for, and signed is what it is about
  const withdraw = async (name: string, from: string, signed: SignedEnvelope, { by = from, signer = signers[by], ...change }: Partial<Answer> & { by?: string; signer?: Signer } = {}) => {
    answer(name, from, undefined, { answer: 'withdrawn', ...change })
    withdrawals.set(answers.at(-1)!.fileId, await makeWithdrawal(signed.Envelope, signer))
  }
  const steps: Steps = {
    envelopeOf: async ({ fileId }) => envelopes.get(fileId)!,
    withdrawalOf: async ({ fileId }) => withdrawals.get(fileId)!,
    publishedKeyOf: async (who) => signers[who]?.publicKeyJwk,
    store: async (one, { envelope, withdrawn }) => {
      const { fileId } = one
      const who = envelope.Signatures.map((signature) => signature.Identity)
      done.push(`store ${fileId}: ${who.toSorted().join(', ')}`)
      Object.assign(one, { signed: who, withdrawn })
      envelopes.set(fileId, envelope)
    },
    remove: async ({ fileId }) => {
      done.push(`remove ${fileId}`)
      answers.splice(
        answers.findIndex((one) => one.fileId === fileId),
        1,
      )
    },
  }
  const takeIn = (change: Partial<Steps> = {}) => takeAnswersIn(contracts, [...answers], identity, { ...steps, ...change })
  return { envelopes, contracts, answers, done, contract, signatureOver, answer, withdraw, withdrawals, steps, takeIn }
}

describe('taking the answers in', () => {
  it('stores the contract with the signature, and only then deletes the answer', async () => {
    const here = frodos()
    const envelope = await here.contract('lease')
    here.answer('lease', sam, await here.signatureOver(envelope, sam))

    const came = await here.takeIn()

    expect(here.done).toEqual([`store lease: ${identity}, ${sam}`, `remove ${sam} 1`])
    expect(came.get('lease')).toEqual({ unusable: [], isChanged: true })
    expect(await checkIntact(here.envelopes.get('lease')!)).toEqual({ intact: true, complete: false })
  })

  it('stores the contract once for two answers that are there at once', async () => {
    const here = frodos()
    const envelope = await here.contract('lease')
    here.answer('lease', sam, await here.signatureOver(envelope, sam))
    here.answer('lease', merry, await here.signatureOver(envelope, merry))

    await here.takeIn()

    expect(here.done.map((line) => line.split(' ')[0])).toEqual(['store', 'remove', 'remove'])
    expect(await checkIntact(here.envelopes.get('lease')!)).toEqual({ intact: true, complete: true })
    expect(here.answers).toEqual([])
  })

  it('takes in the first signature on a contract whose organizer does not sign', async () => {
    const here = frodos()
    const envelope = await here.contract('lease', [sam, merry])
    here.answer('lease', sam, await here.signatureOver(envelope, sam))

    await here.takeIn()

    expect(here.done).toEqual([`store lease: ${sam}`, `remove ${sam} 1`])
  })

  it('only deletes an answer whose signature is in the contract already', async () => {
    const here = frodos()
    const envelope = await here.contract('lease')
    const signature = await here.signatureOver(envelope, sam)
    here.answer('lease', sam, signature)
    await here.takeIn()
    here.done.length = 0
    // The same again, its members in another order
    here.answer('lease', sam, Object.fromEntries(Object.entries(signature).reverse()))

    const came = await here.takeIn()

    expect(here.done).toEqual([`remove ${sam} 1`])
    expect(came.get('lease')).toEqual({ unusable: [] })
  })

  it('leaves a decline where it is, and asks for nothing about it', async () => {
    const here = frodos()
    await here.contract('lease')
    here.answer('lease', sam, undefined, { note: 'No.' })

    const came = await here.takeIn({ envelopeOf: () => Promise.reject(new Error('not to be read')) })

    expect(came.size).toBe(0)
    expect(here.done).toEqual([])
  })

  it.each<[string, Partial<Contract>]>([
    ['is cancelled', { cancelled: { time: '2026-12-29T12:00:00Z', message: '' } }],
    ['cannot be read, which would write it anew without what it said', { unreadable: { fails: 'broken', why: 'Its content is broken.' } }],
  ])('takes nothing in for a contract that %s: the answer that came after it stays where it is, and nothing is asked', async (_, change) => {
    const here = frodos()
    const envelope = await here.contract('lease', undefined, change)
    here.answer('lease', sam, await here.signatureOver(envelope, sam))

    const came = await here.takeIn({ envelopeOf: () => Promise.reject(new Error('not to be read')) })

    expect(came.size).toBe(0)
    expect(here.done).toEqual([])
    expect(here.answers.length).toBe(1)
  })

  it('takes in the signature of somebody who declined first', async () => {
    const here = frodos()
    const envelope = await here.contract('lease')
    here.answer('lease', sam, undefined)
    here.answer('lease', sam, await here.signatureOver(envelope, sam))

    await here.takeIn()

    expect(here.done).toEqual([`store lease: ${identity}, ${sam}`, `remove ${sam} 2`])
    expect(here.answers.map((one) => one.answer)).toEqual(['declined'])
  })

  it('goes by the contracts this identity organizes: an answer to another, or to none, is left alone', async () => {
    const here = frodos()
    const sams = await here.contract('of sam', [sam, merry], { from: sam })
    here.answer('of sam', merry, await here.signatureOver(sams, merry))
    here.answer('of nobody', merry, await here.signatureOver(sams, merry))

    expect((await here.takeIn()).size).toBe(0)
    expect(here.done).toEqual([])
  })
})

describe('a signature that does not count', () => {
  type Here = ReturnType<typeof frodos>
  const cases: [string, (here: Here, envelope: SignedEnvelope) => Promise<void>, string, string][] = [
    [
      'came from another identity than it names',
      async (here, envelope) => here.answer('lease', merry, await here.signatureOver(envelope, sam)),
      merry,
      'the signature in it is not in their name',
    ],
    [
      'is given in a role: Sam signs as a witness',
      async (here, envelope) => here.answer('lease', sam, await here.signatureOver(envelope, sam, { ...signers[sam], role: 'witness' })),
      sam,
      'the signature in it is given in a role, and this app knows none',
    ],
    [
      'does not verify',
      async (here, envelope) => here.answer('lease', sam, { ...(await here.signatureOver(envelope, sam)), TimeStamp: '2026-01-01T00:00:00Z' }),
      sam,
      'The signature of sam.dotyou.cloud does not verify',
    ],
    [
      'is made with a key that is not the one published',
      async (here, envelope) => here.answer('lease', sam, await here.signatureOver(envelope, sam, await signerWithANewKey(sam))),
      sam,
      'signed with a key sam.dotyou.cloud does not publish now, so they have to sign again',
    ],
    ['is no signature', async (here) => here.answer('lease', sam, { Identity: sam, Signature: 0.5 }), sam, ''],
  ]

  it.each(cases)('%s: nothing is stored or deleted, and why is said', async (_, leave, from, reason) => {
    const here = frodos()
    await leave(here, await here.contract('lease'))

    const came = await here.takeIn()

    expect(here.done).toEqual([])
    expect(came.get('lease')).toEqual({ unusable: [{ from, reason: reason || expect.any(String), notNow: false }] })
  })

  it('is the second of two that somebody sent: the first is taken in', async () => {
    const here = frodos()
    const envelope = await here.contract('lease')
    // Two of Sam's own, each of which would count by itself
    here.answer('lease', sam, await here.signatureOver(envelope, sam))
    here.answer('lease', sam, await here.signatureOver(envelope, sam))

    const came = await here.takeIn()

    expect(here.done).toEqual([`store lease: ${identity}, ${sam}`, `remove ${sam} 1`])
    expect(came.get('lease')?.unusable).toEqual([{ from: sam, reason: 'sam.dotyou.cloud has signed twice', notNow: false }])
  })

  it('is of somebody who publishes no key, now: it is looked at again', async () => {
    const here = frodos()
    here.answer('lease', sam, await here.signatureOver(await here.contract('lease'), sam))

    const came = await here.takeIn({ publishedKeyOf: async () => undefined })

    expect(came.get('lease')?.unusable).toEqual([{ from: sam, reason: 'sam.dotyou.cloud publishes no signing key', notNow: true }])
    expect(here.done).toEqual([])
  })

  it('does not count yet when its identity cannot be asked for its key, and is taken in when it can', async () => {
    const here = frodos()
    here.answer('lease', sam, await here.signatureOver(await here.contract('lease'), sam))

    const came = await here.takeIn({ publishedKeyOf: () => Promise.reject(new TypeError('fetch failed')) })

    expect(came.get('lease')?.unusable).toMatchObject([{ from: sam, notNow: true }])
    expect(here.done).toEqual([])
    await here.takeIn()
    expect(here.answers).toEqual([])
  })

  it('is looked at together with the others: identities that are slow to say their key are asked at once', async () => {
    const here = frodos()
    const envelope = await here.contract('lease')
    here.answer('lease', sam, await here.signatureOver(envelope, sam))
    here.answer('lease', merry, await here.signatureOver(envelope, merry))
    const asked: string[] = []
    let bothAsked = () => {}
    const both = new Promise<void>((resolve) => (bothAsked = resolve))

    // Each answers only when the other is asked too
    await here.takeIn({
      publishedKeyOf: async (who) => {
        if (asked.push(who) === 2) bothAsked()
        await both
        return signers[who].publicKeyJwk
      },
    })

    expect(asked.toSorted()).toEqual([merry, sam])
    expect(here.answers).toEqual([])
  })

  it('keeps no other from being taken in, and its identity is asked once for all it left', async () => {
    const here = frodos()
    const envelope = await here.contract('lease')
    const another = await signerWithANewKey(sam)
    for (let i = 0; i < 3; i++) here.answer('lease', sam, await here.signatureOver(envelope, sam, another))
    here.answer('lease', merry, await here.signatureOver(envelope, merry))
    const publishedKeyOf = vi.fn(here.steps.publishedKeyOf)

    const came = await here.takeIn({ publishedKeyOf })

    expect(here.done).toEqual([`store lease: ${identity}, ${merry}`, `remove ${merry} 4`])
    expect(came.get('lease')?.unusable.length).toBe(3)
    expect(publishedKeyOf.mock.calls.map(([who]) => who).toSorted()).toEqual([identity, merry, sam])
  })
})

describe('a signature with a key that its signer does not have any more', () => {
  // Sam signs, and has a new key by the time that Merry's answer comes
  const samHasANewKey = async () => {
    const here = frodos()
    const envelope = await here.contract('lease')
    here.answer('lease', sam, await here.signatureOver(envelope, sam))
    await here.takeIn()
    signers[sam] = await signerWithANewKey(sam)
    here.answer('lease', merry, await here.signatureOver(envelope, merry))
    await here.takeIn()
    return { here, envelope }
  }

  it('gives way to the new one of theirs, and then it is complete', async () => {
    const { here, envelope } = await samHasANewKey()
    const again = await here.signatureOver(envelope, sam)
    here.answer('lease', sam, again)

    await here.takeIn()

    expect(here.contracts[0].signed.toSorted()).toEqual([identity, merry, sam])
    expect(here.envelopes.get('lease')!.Signatures.filter((one) => one.Identity === sam)).toEqual([again])
    expect(await checkIntact(here.envelopes.get('lease')!)).toEqual({ intact: true, complete: true })
    expect(here.answers).toEqual([])
  })

  it('goes with the new one when it was never taken in', async () => {
    const here = frodos()
    const envelope = await here.contract('lease')
    here.answer('lease', sam, await here.signatureOver(envelope, sam))
    signers[sam] = await signerWithANewKey(sam)
    expect((await here.takeIn()).get('lease')?.unusable).toMatchObject([{ from: sam, notNow: false }])
    here.answer('lease', sam, await here.signatureOver(envelope, sam))

    expect((await here.takeIn()).get('lease')?.unusable).toEqual([])
    expect(here.answers).toEqual([])
    expect(here.contracts[0].signed).toEqual([identity, sam])
  })
})

describe('a signature that is withdrawn', () => {
  // Sam's signature is in the lease
  const signedBySam = async () => {
    const here = frodos()
    const envelope = await here.contract('lease')
    here.answer('lease', sam, await here.signatureOver(envelope, sam))
    await here.takeIn()
    here.done.length = 0
    return { here, envelope }
  }
  const signedNow = (here: ReturnType<typeof frodos>) => here.envelopes.get('lease')!.Signatures.map((one) => one.Identity).toSorted()

  it('is taken out, the others are told, and what says so stays: it is not looked at again', async () => {
    const { here, envelope } = await signedBySam()
    await here.withdraw('lease', sam, envelope)

    const came = await here.takeIn()

    expect(here.done).toEqual([`store lease: ${identity}`])
    expect(came.get('lease')).toEqual({ unusable: [], isChanged: true })
    expect(here.contracts[0].withdrawn).toEqual({ [sam]: expect.stringMatching(/Z$/) })
    expect(here.answers.map((one) => one.answer)).toEqual(['withdrawn'])
    expect((await here.takeIn({ envelopeOf: () => Promise.reject(new Error('not to be read')) })).size).toBe(0)
  })

  it('counts by what came last: signed again after it, that is what is in the contract, and the withdrawal goes before the answer', async () => {
    const { here, envelope } = await signedBySam()
    await here.withdraw('lease', sam, envelope)
    const again = await here.signatureOver(envelope, sam)
    here.answer('lease', sam, again)

    await here.takeIn()

    expect(here.done).toEqual([`store lease: ${identity}, ${sam}`, `remove ${sam} 1`, `remove ${sam} 2`])
    expect(here.envelopes.get('lease')!.Signatures.filter((one) => one.Identity === sam)).toEqual([again])
    expect(here.contracts[0].withdrawn, 'that it was withdrawn in between').toHaveProperty([sam])
  })

  it('counts by what came last also when none was taken in yet: nothing is stored, and the signature goes', async () => {
    const here = frodos()
    const envelope = await here.contract('lease')
    here.answer('lease', sam, await here.signatureOver(envelope, sam))
    await here.withdraw('lease', sam, envelope)

    await here.takeIn()

    expect(here.done).toEqual([`remove ${sam} 1`])
    expect(signedNow(here)).toEqual([identity])
  })

  it('stays out when the deleting stops halfway: the signature that was given after the withdrawal never outlives it alone', async () => {
    const { here, envelope } = await signedBySam()
    await here.withdraw('lease', sam, envelope)
    here.answer('lease', sam, await here.signatureOver(envelope, sam))

    await here.takeIn({ remove: () => Promise.reject(new Error('offline')) })
    expect(here.answers.map((one) => one.answer)).toEqual(['withdrawn', 'signed'])
    await here.takeIn({ remove: (one) => (one.answer === 'signed' ? Promise.reject(new Error('offline')) : here.steps.remove(one)) })
    expect(here.answers.map((one) => one.answer)).toEqual(['signed'])
    await here.takeIn()

    expect(here.answers).toEqual([])
    expect(signedNow(here)).toEqual([identity, sam])
  })

  it('is taken out of one that is cancelled too, and of one with everybody’s signature', async () => {
    const { here, envelope } = await signedBySam()
    here.answer('lease', merry, await here.signatureOver(envelope, merry))
    await here.takeIn()
    here.contracts[0].cancelled = { time: '2026-12-29T12:00:00Z', message: '' }
    await here.withdraw('lease', sam, envelope)

    await here.takeIn()

    expect(signedNow(here)).toEqual([identity, merry])
  })

  type Left = (here: ReturnType<typeof frodos>, envelope: SignedEnvelope) => Promise<unknown>
  const notTheirs = 'the withdrawal in it is not one of theirs from this contract'
  it.each<[string, Left, string, string]>([
    ['is from another contract', async (here) => here.withdraw('lease', sam, await here.contract('sale')), sam, notTheirs],
    ['is from another envelope of the same contract', async (here, { Envelope: envelope }) => here.withdraw('lease', sam, { Envelope: { ...envelope, TimeStamp: '2026-01-01T00:00:00Z' }, Signatures: [], NotariusPublicus: [] }), sam, notTheirs],
    ['is sent by somebody else, who took it over', async (here, envelope) => here.withdraw('lease', merry, envelope, { by: sam }), merry, notTheirs],
    ['is Merry’s own', async (here, envelope) => here.withdraw('lease', merry, envelope), merry, ''],
    ['is made up, with a key that is not the one published', async (here, envelope) => here.withdraw('lease', sam, envelope, { signer: await signerWithANewKey(sam) }), sam, 'signed with a key sam.dotyou.cloud does not publish now'],
    [
      'does not hold',
      async (here, envelope) => {
        await here.withdraw('lease', sam, envelope)
        const [one] = here.withdrawals.values()
        one.Signatures[0].TimeStamp = '2026-01-01T00:00:00Z'
      },
      sam,
      'The signature of sam.dotyou.cloud does not verify',
    ],
  ])('stays in when the withdrawal %s, and why is said', async (_, leave, from, reason) => {
    const { here, envelope } = await signedBySam()
    here.answer('lease', merry, await here.signatureOver(envelope, merry))
    await here.takeIn()
    await leave(here, envelope)
    here.done.length = 0

    const came = await here.takeIn()

    expect(signedNow(here)).toContain(sam)
    if (reason) {
      expect(here.done).toEqual([])
      expect(came.get('lease')?.unusable).toEqual([{ from, reason, notNow: false }])
    }
  })

  it('stays in while the withdrawal cannot be read, or its identity cannot be asked: the next reading tries again', async () => {
    const { here, envelope } = await signedBySam()
    await here.withdraw('lease', sam, envelope)
    const offline = () => Promise.reject(new TypeError('fetch failed'))

    for (const change of [{ withdrawalOf: offline }, { publishedKeyOf: offline }]) {
      expect((await here.takeIn(change)).get('lease')?.unusable).toMatchObject([{ from: sam, notNow: true }])
      expect(signedNow(here)).toEqual([identity, sam])
    }
    await here.takeIn()
    expect(signedNow(here)).toEqual([identity])
  })
})

describe('an answer that cannot be read now', () => {
  it('keeps those after it from the same person waiting, untaken and undeleted, and nobody else', async () => {
    const here = frodos()
    const envelope = await here.contract('lease')
    here.answer('lease', sam, await here.signatureOver(envelope, sam))
    await here.takeIn()
    here.done.length = 0
    await here.withdraw('lease', sam, envelope)
    const again = await here.signatureOver(envelope, sam)
    here.answer('lease', sam, again)
    here.answer('lease', merry, await here.signatureOver(envelope, merry))

    const came = await here.takeIn({ withdrawalOf: () => Promise.reject(new TypeError('fetch failed')) })

    expect(here.done).toEqual([`store lease: ${identity}, ${merry}, ${sam}`, `remove ${merry} 3`])
    expect(came.get('lease')?.unusable).toEqual([{ from: sam, reason: 'the withdrawal in it could not be read', notNow: true }])
    await here.takeIn()
    expect(here.answers).toEqual([])
    expect(here.envelopes.get('lease')!.Signatures.filter((one) => one.Identity === sam)).toEqual([again])
  })
})

describe('an answer that is deleted and changed nothing', () => {
  it('is told: at the reading that did it, and at those after it while the page is open', async () => {
    const here = frodos()
    const envelope = await here.contract('lease')
    here.answer('lease', sam, await here.signatureOver(envelope, sam))
    await here.withdraw('lease', sam, envelope)

    const { unused } = (await here.takeIn()).get('lease')!

    expect(unused).toEqual([{ fileId: `${sam} 1`, from: sam, what: 'signature', reason: 'they withdrew after it' }])
    const first = withUnused({}, { lease: { unusable: [], unused } })
    const other = { fileId: 'another', from: merry, what: 'withdrawal' as const, reason: 'they signed after it' }
    expect(withUnused(first, {})).toEqual({ lease: { unusable: [], unused } })
    expect(withUnused(first, { lease: { unusable: [], failed: 'why', unused: [other] } })).toEqual({ lease: { unusable: [], failed: 'why', unused: [...unused!, other] } })
    expect(withUnused(first, { lease: { unusable: [], unused } }), 'once, when it could not be deleted at first').toEqual(first)
  })

  it('is told of one with an earlier key too, when a later one counts', async () => {
    const here = frodos()
    const envelope = await here.contract('lease')
    here.answer('lease', sam, await here.signatureOver(envelope, sam))
    signers[sam] = await signerWithANewKey(sam)
    here.answer('lease', sam, await here.signatureOver(envelope, sam))

    const came = await here.takeIn()

    expect(here.answers).toEqual([])
    expect(came.get('lease')?.unused).toEqual([{ fileId: `${sam} 1`, from: sam, what: 'signature', reason: 'it is with an earlier key, and they have signed again since' }])
  })
})

describe('what goes wrong', () => {
  const withTwo = async () => {
    const here = frodos()
    for (const name of ['lease', 'sale']) here.answer(name, sam, await here.signatureOver(await here.contract(name), sam))
    return here
  }

  it('with storing one contract deletes no answer to it, and leaves the others', async () => {
    const here = await withTwo()
    const refused = new Error('refused')

    const came = await here.takeIn({
      store: (contract, change) => (contract.fileId === 'lease' ? Promise.reject(refused) : here.steps.store(contract, change)),
    })

    expect(here.done).toEqual([`store sale: ${identity}, ${sam}`, `remove ${sam} 2`])
    expect(came.get('lease')).toEqual({ unusable: [], failed: refused })
    expect(came.get('sale')).toEqual({ unusable: [], isChanged: true })
    expect(here.answers.map((one) => one.contractId)).toEqual(['id-of-lease'])
  })

  it('with reading one contract leaves the others', async () => {
    const here = await withTwo()

    await here.takeIn({
      envelopeOf: (contract) => (contract.fileId === 'lease' ? Promise.reject(new Error('gone')) : here.steps.envelopeOf(contract)),
    })

    expect(here.done).toEqual([`store sale: ${identity}, ${sam}`, `remove ${sam} 2`])
  })

  it('is nothing when the contract changed in between: the answer stays, and the next reading takes it in', async () => {
    const here = frodos()
    here.answer('lease', sam, await here.signatureOver(await here.contract('lease'), sam))

    const came = await here.takeIn({ store: () => Promise.reject(new ContractChanged()) })

    expect(came.get('lease')).toEqual({ unusable: [], failed: undefined })
    expect(here.answers.length).toBe(1)
    await here.takeIn()
    expect(here.answers).toEqual([])
  })

  it('with deleting an answer leaves the signature in, and the next reading deletes it', async () => {
    const here = frodos()
    here.answer('lease', sam, await here.signatureOver(await here.contract('lease'), sam))

    const came = await here.takeIn({ remove: () => Promise.reject(new Error('offline')) })

    expect(came.get('lease')).toEqual({ unusable: [], isChanged: true })
    here.done.length = 0
    await here.takeIn()
    expect(here.done, 'it is not stored again').toEqual([`remove ${sam} 1`])
  })
})
