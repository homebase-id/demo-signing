import type { EnvelopeCheck } from './checkEnvelope'

// The check started last, what the two boxes held when it started and what it has shown so far
export interface CheckRun {
  run: number
  pasted?: string
  givenText?: string
  check?: EnvelopeCheck | 'failed'
  done: boolean
}

export const noCheck: CheckRun = { run: 0, done: true }

export const started = (run: number, pasted: string, givenText: string): CheckRun => ({ run, pasted, givenText, done: false })

// An earlier check's answers are dropped; the last one's are kept whatever the boxes hold meanwhile
export const answered = (state: CheckRun, run: number, check: EnvelopeCheck | 'failed'): CheckRun =>
  run === state.run ? { ...state, check } : state

export const finished = (state: CheckRun, run: number): CheckRun => (run === state.run ? { ...state, done: true } : state)

// A result belongs to what both boxes held when it was made: it is shown for that only
const isFor = (state: CheckRun, pasted: string, givenText: string) => state.pasted === pasted && state.givenText === givenText

export const shownFor = (state: CheckRun, pasted: string, givenText: string) =>
  isFor(state, pasted, givenText) ? state.check : undefined

export const isCheckingFor = (state: CheckRun, pasted: string, givenText: string) =>
  isFor(state, pasted, givenText) && !state.done
