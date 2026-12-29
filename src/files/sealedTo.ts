import { SEALED_TO as name } from '../auth/auth'
import type { SendTo } from './drive'

// To which key of a recipient's drive a file was sealed last, when, and how often to that one: kept in this browser until it has arrived. So what is
// refused is not sent again without end

const minute = 60_000
const waits = [minute, 10 * minute, 60 * minute, 24 * 60 * minute]

type Kept = Record<string, { version: string; to: Record<string, { key: string; at: number; times: number }> }> // by file id

const read = (): Kept => {
  try {
    return JSON.parse(localStorage.getItem(name) ?? '{}')
  } catch {
    return {}
  }
}
// A browser that keeps nothing keeps no sign-in either
const change = (how: (kept: Kept) => void) => {
  const kept = read()
  how(kept)
  try {
    localStorage.setItem(name, JSON.stringify(kept))
  } catch (e) {
    console.error('What was sent is not kept in this browser:', e)
  }
}

// Of another version of the file nothing is known any more
export function noteSealed(fileId: string, version: string, sendTo: SendTo): void {
  if (!Object.keys(sendTo).length) return
  change((kept) => {
    const to = kept[fileId]?.version === version ? kept[fileId].to : {}
    for (const [who, key] of Object.entries(sendTo)) to[who] = { key, at: Date.now(), times: to[who]?.key === key ? to[who].times + 1 : 1 }
    kept[fileId] = { version, to }
  })
}

// At once to another key than it was sealed to, and else after a longer wait each time
export function mayBeSentAgain(fileId: string, version: string | undefined, who: string, key: string): boolean {
  const file = read()[fileId]
  const last = file && (version === undefined || file.version === version) ? file.to[who] : undefined
  return last?.key !== key || Date.now() >= last.at + (waits[last.times - 1] ?? waits.at(-1)!)
}

export const forgetSealed = (fileId: string): void => {
  if (fileId in read()) change((kept) => delete kept[fileId])
}
