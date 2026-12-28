import { vi } from 'vitest'

// What the tests of the sign-in share

export const location = { hostname: 'dev.dotyou.cloud', host: 'dev.dotyou.cloud:3020', origin: 'https://dev.dotyou.cloud:3020', href: '' }

export const frodo = 'frodo.dotyou.cloud'
export const finalize = '/auth/finalize'
export const answerOf = (identity: string) => `?identity=${identity}&public_key=eyJrdHkiOiJFQyJ9&salt=c2FsdA%3D%3D&state=`
export const notHere = 'This sign-in could not be finished here. Please sign in again.'

// The browser's storage for this site, as a Map the tests read and change
export function stubLocalStorage() {
  const kept = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (name: string) => kept.get(name) ?? null,
    setItem: (name: string, value: string) => void kept.set(name, value),
    removeItem: (name: string) => void kept.delete(name),
  })
  return kept
}
