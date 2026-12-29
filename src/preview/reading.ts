import type { Content } from './previewKind'

// How far a document on the screen is read, and how often that was tried
export type Reading = { tries: number } & ({ is: 'reading' } | { is: 'here'; content: Content } | { is: 'not read'; line: string })

// The reader asks for it once more: only one that failed is read again
export const readAgain = (state: Reading): Reading => (state.is === 'not read' ? { is: 'reading', tries: state.tries + 1 } : state)
