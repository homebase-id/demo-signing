import { stringGuidsEqual } from '@homebase-id/js-lib/helpers'
import { isHeld } from '../check/checkContract'
import { askForKey, whoseIs, type SignatureIs } from '../check/checkEnvelope'
import {
  checkIntact,
  clockToleranceSeconds,
  dataHashOf,
  envelopeAsJson,
  EnvelopeRefused,
  readSignedEnvelope,
  type CurrentKeyOf,
  type EnvelopeContent,
  type EnvelopeSignature,
  type SignedEnvelope,
} from '../envelope'
import { isSameKey } from '../envelope/es384'
import { readTime } from '../envelope/time'
import { allSignedBy, signedBy, type Answer, type Reason } from '../files/answerFile'
import { namedTwice } from '../files/chosenFiles'
import { unknownTitle, whyTooMuch, type Contract } from '../files/contractFile'
import { fileContentType, payloadKeyOf, type Documents, type StoredDocument } from '../files/documentsFile'
import { storedLengthOf, type ContractReader } from '../files/readPayload'
import { NotTheDocument, TooLarge } from '../files/refusal'
import { cut, isPlainLine, oneLine } from '../people/name'
import { contractType, takesEffect } from './signAndSend'
import { isInEffect, type Known } from './standing'

// A contract as its envelope has it, with what was checked of it. The screen says no more than is here: the words beside the
// envelope are not signed
export interface OpenedContract {
  known: Known // what standing.ts goes by
  answer?: Answer // with what the reader signed
  envelope?: SignedEnvelope // what is shown, and so what is signed. None when nothing of it can be shown
  notTrusted?: string // why not
  fails?: Reason // a check, which rejectContract.ts goes by
  dataHash?: string // what a signature on it is over
  title?: string
  deadline?: string
  message: string // nobody signed it. Of one the reader signed, the one they were told then
  signers: OpenedSigner[]
  documents?: Documents // none before they have come
  files: OpenedFile[]
}

export interface OpenedSigner {
  identity: string
  signedAt?: string // by their own clock: only a notary's time is one to rely on
  isTimeWrong?: boolean // it cannot be, whoever's clock it was
  signature?: SignatureIs
}

export interface OpenedFile {
  key: string // another one when the envelope is another, or another file came
  name: string // as it is shown, and saved
  size: number
  content: EnvelopeContent
  stored?: StoredDocument
  isAnother: boolean // what came, or did not, is not what the envelope holds
}

/**
 * The contract as its envelope has it, without its documents (withDocuments), for the list, the page and a signature alike.
 * When what the reader signed, by their answers, is no longer there, it is that, with what its organizer did.
 */
export async function openContract(contract: Contract, reader: ContractReader, identity: string, answers: Answer[] = [], now = Date.now()): Promise<OpenedContract> {
  const answer = signedBy(identity, contract, answers)
  const kept = answer?.signed
  const given = kept ? { ...contract, message: answer.message ?? '' } : contract
  const came = contract.organizerDid ? undefined : { ...(await opened(given, reader.envelope, identity, now, allSignedBy(identity, contract, answers), answer?.confirmed)), answer }
  if (came && (!kept || (await isStillThere(kept, came, identity)))) return came
  const asSigned: Contract = { ...given, unreadable: undefined, organizerDid: contract.organizerDid ?? 'changed' }
  return { ...(await opened(asSigned, async () => new TextEncoder().encode(envelopeAsJson(kept!)), identity, now)), answer }
}

// The envelope they signed, with a signature of each who had signed by then, but for who withdrew: another one when they had to sign
// again. Theirs is added when the organizer opens the app
const isStillThere = async (signed: SignedEnvelope, { known, notTrusted, dataHash, envelope }: OpenedContract, reader: string): Promise<boolean> =>
  !notTrusted &&
  dataHash === (await dataHashOf(signed.Envelope)) &&
  signed.Signatures.every(({ Identity: who }) => who === reader || known.withdrawn?.[who] || envelope!.Signatures.some((other) => other.Identity === who))

async function opened(contract: Contract, envelope: ContractReader['envelope'], identity: string, now: number, gave: Answer[] = [], confirmed?: string): Promise<OpenedContract> {
  const { uniqueId, from, cancelled, withdrawn, organizerDid, message } = contract
  const beside = { uniqueId, from, cancelled, withdrawn, organizerDid, documentsMissing: true }
  // Nothing of it is shown but that, and nobody it names is asked anything
  const notShown = (fails: Reason, notTrusted: string): OpenedContract => ({
    known: { ...beside, signers: [], signed: [], notTrusted },
    notTrusted,
    fails,
    title: unknownTitle,
    message,
    signers: [],
    files: [],
  })

  if (contract.unreadable) return notShown(contract.unreadable.fails, contract.unreadable.why)
  let signed: SignedEnvelope
  try {
    signed = await readSignedEnvelope(await envelope())
  } catch (e) {
    if (!(e instanceof EnvelopeRefused)) throw e
    return notShown(e instanceof TooLarge ? 'too large' : 'broken', `What came with it cannot be read as a signed envelope: ${oneLine(e.message)}`)
  }

  const { Signers: names = [], Contents: contents, AdditionalInfo: info = {} } = signed.Envelope
  const title = textOf(info.title)
  const deadline = timeOf(info.deadline)
  const tooMuch = whyTooMuch(
    { title: title ?? '', message: '', deadline, signers: names },
    contents.map(({ Name: name, ContentLength: size }) => ({ name, size, type: '' })),
  )
  if (tooMuch) return notShown('too large', `Nobody can send this with this app: ${tooMuch}.`)

  // An envelope nobody has signed yet is not called intact, and is no reason not to trust it
  const { intact, problem } = signed.Signatures.length ? await checkIntact({ ...signed, NotariusPublicus: [] }) : { intact: false, problem: undefined }
  const { fails, notTrusted } =
    whyNotTrusted(contract, identity, signed) ??
    whyNotAllShown(signed) ??
    (problem ? { fails: 'signature' as const, notTrusted: oneLine(problem) } : undefined) ??
    (await whyNotClosed(signed, from, identity, gave)) ??
    {}
  // Whose the closure and the signatures are is asked of everybody until each is confirmed, which the reader's answer says then, and never again. The
  // app of an organizer asked before it closed it
  const [closure] = notTrusted ? [] : signed.NotariusPublicus
  const closed: Known['closed'] = closure && { time: closure.TimeStamp, is: from === identity || closure.Signature === confirmed ? 'theirs' : 'checking' }
  const signature: SignatureIs = closed?.is ?? 'checking'
  const signers = names.map((signer): OpenedSigner => {
    const theirs = intact ? signed.Signatures.find((one) => one.Identity === signer && isUnderstood(one)) : undefined
    if (!theirs) return { identity: signer }
    const { TimeStamp: signedAt } = theirs
    return { identity: signer, signedAt, isTimeWrong: isTimeWrong(signedAt, signed.Envelope.TimeStamp, now), signature }
  })
  const whoSigned = signers.filter((signer) => signer.signedAt).map((signer) => signer.identity)

  const dataHash = await dataHashOf(signed.Envelope)
  return {
    known: { ...beside, signers: names, signed: whoSigned, signatures: Object.fromEntries(whoSigned.map((signer) => [signer, signature])), closed, deadline, notTrusted },
    dataHash,
    envelope: signed,
    notTrusted,
    fails,
    title: title && oneLine(title).trim(),
    deadline,
    message,
    signers,
    files: contents.map((content, i) => ({ key: `${dataHash} ${i}`, name: oneLine(content.Name), size: content.ContentLength, content, isAnother: false })),
  }
}

/**
 * With its documents, when they have come: the first content of the envelope is the first payload, and so on. What came for
 * one is another when it isn't of the length that the content is stored in, and all are when there are more or fewer.
 */
export function withDocuments(contract: OpenedContract, documents: Documents | undefined): OpenedContract {
  if (!documents) return contract
  const { stored } = documents
  const files = contract.files.map((file, i): OpenedFile => {
    const came = stored.find(({ key }) => key === payloadKeyOf(i))
    const isAnother = stored.length !== contract.files.length || came?.storedLength !== storedLengthOf(file.size)
    return { ...file, key: `${contract.dataHash} ${documents.fileId} ${i}`, stored: came, isAnother }
  })
  return knowing({ ...contract, known: { ...contract.known, documentsMissing: false }, documents, files })
}

// Every signature of a contract is that of a signer. A role would say that it is given as something else, a witness for one
export const isUnderstood = ({ Role: role }: Pick<EnvelopeSignature, 'Role'>): boolean => role === undefined

// Before there was anything to sign, or in the future: by more than clocks differ
function isTimeWrong(signedAt: string, sentAt: string, now: number): boolean {
  const [signed, sent] = [readTime(signedAt)!, readTime(sentAt)!]
  return signed < sent - clockToleranceSeconds || isFromTheFuture(signedAt, now)
}

export const isFromTheFuture = (time: string, now = Date.now()): boolean => readTime(time)! > now / 1000 + clockToleranceSeconds

const textOf = (value: unknown) => (typeof value === 'string' ? value : undefined)
const timeOf = (value: unknown) => (typeof value === 'string' && readTime(value) !== undefined ? value : undefined)

type Failing = { fails: Reason; notTrusted: string } | undefined

function whyNotTrusted({ from, uniqueId }: Contract, reader: string, { Envelope: { Contents: contents, Signers: signers = [], AdditionalInfo: info = {} } }: SignedEnvelope): Failing {
  const [organizer, contractId] = [textOf(info.organizer), textOf(info.contractId)]
  const anotherOrganizer = (notTrusted: string) => ({ fails: 'another organizer' as const, notTrusted })
  if (!organizer) return anotherOrganizer(`It came from ${from}, and does not say who its organizer is.`)
  if (organizer !== from) return anotherOrganizer(`It came from ${from}, and names ${cut(oneLine(organizer))} as its organizer.`)
  if (from !== reader && !signers.includes(reader)) return { fails: 'not a signer', notTrusted: 'It was sent to you, and you are not on its list of signers.' }
  // An organizer could put the signatures on one that is cancelled in a new one
  if (!contractId || !stringGuidsEqual(contractId, uniqueId)) return { fails: 'broken', notTrusted: 'What is signed with it belongs to another contract.' }
  const twice = namedTwice(contents.map((content) => content.Name))
  if (twice !== undefined) return { fails: 'broken', notTrusted: `It names two documents ${oneLine(twice)}.` }
  return undefined
}

// Whoever signs, signs all of the envelope: a part that is not shown would be signed unseen
function whyNotAllShown({ Envelope: envelope, Signatures: signatures }: SignedEnvelope): Failing {
  const { EnvelopeType: type, EnvelopeSubType: subType, Contents: contents, AdditionalInfo: info = {} } = envelope
  const quoted = (text: string) => `“${cut(oneLine(text))}”`
  const notShown = (notTrusted: string) => ({ fails: 'not shown' as const, notTrusted })
  if (type !== contractType) return { fails: 'no contract', notTrusted: `What is signed with it is ${quoted(type)}, and no contract.` }
  if (subType !== undefined)
    return { fails: 'no contract', notTrusted: `What is signed with it is a contract of the kind ${quoted(subType)}, which this app does not know.` }

  const hidden = Object.keys(info).filter((name) => !['title', 'organizer', 'deadline', 'contractId', 'takesEffect'].includes(name))
  if (hidden.length) return notShown(`Whoever signs it also signs what it says under ${quoted(hidden.join(', '))}, which this app does not show.`)
  if (info.title !== undefined && textOf(info.title) === undefined) return notShown('Its title is not a text.')
  const unseen = [String(info.title ?? ''), ...contents.map((content) => content.Name)].find((text) => !isPlainLine(text))
  if (unseen !== undefined) return notShown(`There are characters that cannot be seen in ${quoted(unseen)}.`)
  if (info.deadline !== undefined && timeOf(info.deadline) === undefined) return notShown('Its deadline is not a time.')
  if (info.takesEffect !== takesEffect) return notShown('It does not say when it takes effect in the words that this app shows.')
  const other = signatures.find((signature) => !isUnderstood(signature))
  if (other) return notShown(`The signature of ${other.Identity} is not one this app understands: it is given as ${quoted(other.Role!)}.`)
  return undefined
}

/**
 * A contract is closed once, by its organizer, over the signature of everybody, each of which counts: with any other closure it is a broken
 * one. Nobody is asked for a key here, and two are known: the organizer closed it with the key they signed with, and the reader has every signature they gave,
 * any of which it may be: the last one can have come too late
 */
async function whyNotClosed(signed: SignedEnvelope, organizer: string, reader: string, gave: Answer[]): Promise<Failing> {
  const { Signatures: signatures, NotariusPublicus: closures } = signed
  const [closure] = closures
  if (!closure) return undefined
  const broken = (notTrusted: string) => ({ fails: 'broken' as const, notTrusted })
  if (closures.length > 1) return broken('It was closed more than once.')
  if (closure.Identity !== organizer) return broken(`It was closed by ${closure.Identity}, who is not its organizer.`)
  if (!isUnderstood(closure)) return broken(`${organizer} closed it as “${cut(oneLine(closure.Role!))}”, which this app does not know.`)
  const { complete, problem } = await checkIntact(signed)
  if (problem) return broken(oneLine(problem))
  if (!complete) return broken('It was closed before everybody had signed.')

  const isWith = (who: string, { PublicKeyJwkBase64Url: key }: EnvelopeSignature) => signatures.every((one) => one.Identity !== who || isSameKey(one.PublicKeyJwkBase64Url, key))
  if (!isWith(organizer, closure)) return broken(`It was closed over a signature of ${organizer} with another key, which does not count.`)
  const isTheirs = gave.some(({ signature }) => !signature || isWith(reader, signature as EnvelopeSignature))
  // Who has none installed the app anew, or never signed: whether that one is theirs is for the key they publish to say
  if (reader !== organizer && gave.length && !isTheirs) return broken('It was closed over a signature in your name that is not yours.')
  return undefined
}

/**
 * Whose the signatures are, and whether the reader's own answer still counts, as each identity answers: that is asked with each
 * reading of the list, of one that is closed with the closure, until everything in that is confirmed: nobody is asked about one that is known to
 * be in effect. Nor about one that is not intact, or is not shown.
 */
export async function askWhoSigned(opened: OpenedContract, publishedKeyOf: CurrentKeyOf, show: (opened: OpenedContract) => void = () => {}): Promise<OpenedContract> {
  const { envelope, answer, known } = opened
  let now = opened
  const ask = async (signature: EnvelopeSignature, known: (is: SignatureIs) => WhoSigned) => {
    const found = known(whoseIs(await askForKey(publishedKeyOf, signature)))
    now = withKeys(now, found)
    show(now)
  }
  if (!envelope || isInEffect(known)) return opened
  const { closed } = known
  await Promise.all([
    ...envelope.Signatures.filter(({ Identity: who }) => known.signatures?.[who]).map((signature) => ask(signature, (is) => ({ signatures: { [signature.Identity]: is } }))),
    ...(closed ? [ask(envelope.NotariusPublicus[0], (is) => ({ closed: { ...closed, is } }))] : []),
    ...(answer?.signature && !closed ? [ask(answer.signature as EnvelopeSignature, (is) => ({ isAnswerOld: is === 'another key' }))] : []),
  ])
  return now
}

type WhoSigned = Pick<Known, 'signatures' | 'isAnswerOld' | 'closed'>

// What was found out of them, here or for the list. A signature with another key than its signer publishes now does not count, and
// they have to sign again
export function withKeys(opened: OpenedContract, { signatures: found, isAnswerOld = opened.known.isAnswerOld, closed = opened.known.closed }: WhoSigned): OpenedContract {
  const signatures = { ...opened.known.signatures, ...found }
  const signed = opened.known.signers.filter((signer) => signatures[signer] && signatures[signer] !== 'another key')
  return {
    ...opened,
    known: { ...opened.known, isAnswerOld, closed, signed, signatures },
    signers: opened.signers.map((signer) => ({ ...signer, signature: signatures[signer.identity] })),
  }
}

// It fails another check: the first one is said
const failing = (opened: OpenedContract, fails: Reason, notTrusted: string): OpenedContract =>
  opened.notTrusted ? opened : { ...opened, fails, notTrusted, known: { ...opened.known, notTrusted } }

// another: the keys of the documents that were read, and are not what the envelope holds
export function knowing(opened: OpenedContract, another: ReadonlySet<string> = new Set()): OpenedContract {
  const files = opened.files.map((file) => (another.has(file.key) ? { ...file, isAnother: true } : file))
  const one = files.find((file) => file.isAnother)
  return one ? failing({ ...opened, files }, 'document', `What came as ${one.name} is not the document it names.`) : { ...opened, files }
}

// Of the type a browser opens nothing for: what it is comes from whoever sent it
export async function wholeFile(file: OpenedFile, reader: ContractReader): Promise<Blob> {
  const type = fileContentType
  // Grown a piece at a time, so that they are not held twice
  let whole = new Blob([], { type })
  const held = await isHeld(file, reader, (piece) => {
    whole = new Blob([whole, piece as Uint8Array<ArrayBuffer>], { type })
  })
  if (!held) throw new NotTheDocument(file)
  return whole
}
