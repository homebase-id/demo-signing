import type { ShownFile } from './DocumentView'
import { isShownHere } from './previewKind'

// Anything signed must be viewed: which documents were, and what is left before somebody can sign. The review of a contract
// and the last step of a new one go by it (useViewing.ts). It is a help against signing unseen, and no proof that somebody
// read: it is kept while the page shows them, and nothing of it is stored or sent

// By the key of a document, which is another one when its content is, or the contract that names it
export interface Viewing {
  ended: ReadonlySet<string> // its end was in sight, painted
  notWhole: ReadonlySet<string> // that not all of it can be shown came out as it was drawn
  downloaded: ReadonlySet<string>
}
export const nothingViewed: Viewing = { ended: new Set(), notWhole: new Set(), downloaded: new Set() }

export const noted = (viewing: Viewing, what: keyof Viewing, key: string): Viewing =>
  viewing[what].has(key) ? viewing : { ...viewing, [what]: new Set([...viewing[what], key]) }

export type Viewed = 'viewed' | 'to view' | 'to download'

// One that can be shown whole counts when it was followed to its end, and any other when it was downloaded, to be read
// elsewhere. One that did not come, or is not the one the contract names, never does
export function howViewed(file: ShownFile, { ended, notWhole, downloaded }: Viewing): Viewed {
  if (!file.read || file.isAnother) return 'to view'
  if (isShownHere(file) && !notWhole.has(file.key)) return ended.has(file.key) ? 'viewed' : 'to view'
  return downloaded.has(file.key) ? 'viewed' : 'to download'
}

export interface Left {
  words: string // on the button that stands where Sign will be
  next: number // which document it goes to
}

// None when there is nothing left. The next one is the one after the document that is shown, round to that one itself
export function whatIsLeft(files: ShownFile[], viewing: Viewing, at: number): Left | undefined {
  const left = files.map((file, i) => ({ i, is: howViewed(file, viewing) })).filter(({ is }) => is !== 'viewed')
  if (!left.length) return undefined
  const next = left.find(({ i }) => i > at) ?? left[0]
  if (next.i === at) return { words: next.is === 'to download' ? 'Download it to sign' : 'View it to the end to sign', next: at }
  return { words: `View ${left.length} more ${left.length === 1 ? 'document' : 'documents'} to sign`, next: next.i }
}
