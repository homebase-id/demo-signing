import { whyNotThese } from '../files/chosenFiles'
import { contentFits, maxMessage, type About, type Contract } from '../files/contractFile'
import type { SendTo } from '../files/drive'
import type { SignerAnswer } from '../connections/signers'
import { dayOf, deadlineOf, isPast } from './deadline'
import type { NewContract } from './signAndSend'

export const maxTitle = 100
export const maxSigners = 20

export interface Picked {
  odinId: string
  answer?: SignerAnswer // none while they are asked
}

// A contract as it is being written
export interface Draft {
  title: string
  message: string
  day: string // the deadline's, as a date box gives it; empty for none
  files: File[]
  organizerSigns: boolean
  picked: Picked[]
  replaces?: About['replaces']
}

// One to take the place of a contract that is out: the same but for the files, which are chosen again. Whether each signer
// can be sent to is asked again too
export const draftInPlaceOf = ({ uniqueId, title, message, deadline, signers }: Contract, organizer: string): Draft => ({
  title,
  message,
  day: deadline ? dayOf(deadline) : '',
  files: [],
  organizerSigns: signers.includes(organizer),
  picked: signers.filter((signer) => signer !== organizer).map((odinId) => ({ odinId })),
  replaces: { id: uniqueId, title },
})

export const contractOfDraft = ({ title, message, day, files, organizerSigns, picked, replaces }: Draft, organizer: string): NewContract => ({
  title: title.trim(),
  message: message.trim(),
  deadline: deadlineOf(day),
  signers: [...(organizerSigns ? [organizer] : []), ...picked.map((one) => one.odinId)],
  files,
  replaces,
})

// What is still to be done before it can go out, or why it cannot, in a line for the person
export function whyNotYet(draft: Draft, organizer: string, now = Date.now()): string | undefined {
  const contract = contractOfDraft(draft, organizer)
  const { title, message, deadline, signers, files } = contract

  if (!title) return 'Give the contract a title.'
  if (title.length > maxTitle) return `The title is longer than ${maxTitle} characters.`
  if (files.length < 1) return 'Choose the files to sign.'
  const filesProblem = whyNotThese(files)
  if (filesProblem) return filesProblem
  if (signers.length < 1) return 'Say who signs.'
  if (signers.length > maxSigners) return `These are ${signers.length} signers. One contract takes ${maxSigners} at most.`
  if (draft.picked.some((one) => !one.answer)) return 'One moment: asking whether everybody can be sent to…'
  const notReady = draft.picked.filter((one) => one.answer?.is !== 'ready').map((one) => one.odinId)
  if (notReady.length) return `Remove ${notReady.join(', ')}: only somebody who is ready can be on a contract.`
  if (message.length > maxMessage) return `The message is longer than ${maxMessage} characters.`
  if (deadline && isPast(deadline, now)) return 'The deadline is over already. Choose a later day.'
  if (!contentFits(contract, files)) return 'The title, the message and the names of the files are too long together. Make one of them shorter.'

  return undefined
}

// The button's words, which the question repeats: who signs, and whether anybody is sent anything
export const whatIsDone = (draft: Draft): string =>
  !draft.organizerSigns ? 'Send' : draft.picked.length ? 'Sign and send' : 'Sign and store'

// Everybody picked, with the key the contract is sealed to for them
export const sendToOf = (draft: Draft): SendTo =>
  Object.fromEntries(draft.picked.flatMap(({ odinId, answer }) => (answer?.is === 'ready' ? [[odinId, answer.publicKeyJwk]] : [])))
