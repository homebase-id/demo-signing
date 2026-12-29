import { whyNotYet, type Draft } from './draft'

// The steps of New contract. What is asked of each part is what draft.ts asks of the whole

export const steps = ['documents', 'people', 'message', 'review'] as const
export type Step = (typeof steps)[number]

export const nameOfStep: Record<Step, string> = {
  documents: 'Documents',
  people: 'People',
  message: 'Message and deadline',
  review: 'Look it over',
}

export const stepBefore = (step: Step): Step | undefined => steps[steps.indexOf(step) - 1]
export const stepAfter = (step: Step): Step | undefined => steps[steps.indexOf(step) + 1]

const nothingWrong: Draft = {
  title: 'A title',
  message: '',
  day: '',
  files: [{ name: 'a file', size: 1, type: '' } as File],
  organizerSigns: true,
  picked: [],
}

// Why it does not go on from this step yet, in a line for the person: about what is filled in there, and nothing else
export function whyNotOn(step: Step, draft: Draft, organizer: string, now?: number): string | undefined {
  const { title, files, organizerSigns, picked, message, day } = draft
  const part = {
    documents: { title, files },
    people: { organizerSigns, picked },
    message: { message, day },
    review: draft,
  }[step]
  return whyNotYet({ ...nothingWrong, ...part }, organizer, now)
}

export const nothingYet: Draft = { title: '', message: '', day: '', files: [], organizerSigns: true, picked: [] }

// Whether something is lost by leaving: what it began with is not
export function isFilledIn(draft: Draft, atFirst: Draft): boolean {
  const written = ({ title, message, day, organizerSigns, picked }: Draft) => JSON.stringify([title, message, day, organizerSigns, picked.map((one) => one.odinId)])
  return draft.files.length > 0 || written(draft) !== written(atFirst)
}
