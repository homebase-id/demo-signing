import type { EnvelopeCheck } from './checkEnvelope'

// The check started last, the text it was started for and what it has shown so far
export interface CheckRun {
  run: number
  text?: string
  check?: EnvelopeCheck | 'failed'
  done: boolean
}

export const noCheck: CheckRun = { run: 0, done: true }

export const started = (run: number, text: string): CheckRun => ({ run, text, done: false })

// An earlier check's answers are dropped; the last one's are kept whatever the box holds meanwhile
export const answered = (state: CheckRun, run: number, check: EnvelopeCheck | 'failed'): CheckRun =>
  run === state.run ? { ...state, check } : state

export const finished = (state: CheckRun, run: number): CheckRun => (run === state.run ? { ...state, done: true } : state)

// A result belongs to the text it was made from: it is shown for that text only
export const shownFor = (state: CheckRun, pasted: string) => (state.text === pasted ? state.check : undefined)

export const isCheckingFor = (state: CheckRun, pasted: string) => state.text === pasted && !state.done
