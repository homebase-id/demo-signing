import type { ShownFile } from './DocumentView'
import { isShownHere } from './previewKind'

// Anything signed must be viewed: what counts as viewed, and what is left before somebody can sign, for the review of a contract
// and the last step of a new one. A help against signing unseen, and no proof that somebody read: nothing of it is stored or sent

// How wide something has to be on the screen for its text to be read, in the browser's pixels. A page of a PDF: half a pixel
// for each of its points, which an A4 page has at the width of a phone. A picture: a seventh of its own pixels, counted in those
// of the screen, at which the letters of a page that a phone took a photo of are still seven of them tall
export const readableWidth = {
  page: (points: number) => points / 2,
  picture: (pixels: number, pixelRatio: number) => pixels / 7 / pixelRatio,
}

// Which places down a page have to come in sight, from 0 for its upper edge to 1 for its lower, by its height on the screen
export const partsOf = (height: number): number[] => {
  const count = Math.max(2, Math.ceil(height / 200))
  return Array.from({ length: count }, (_, i) => (i + 1) / count)
}

// By the key of a document, which is another one when its content is, or the contract that names it
export interface Viewing {
  seen: ReadonlyMap<string, readonly boolean[]> // of each of its pages, once they are there. A picture and a text are one page
  notWhole: ReadonlyMap<string, readonly string[]> // why not all of it can be shown, as it came out while it was drawn
  downloaded: ReadonlySet<string>
}
export const nothingViewed: Viewing = { seen: new Map(), notWhole: new Map(), downloaded: new Set() }

export type Noted =
  | { is: 'drawn'; pages: number }
  | { is: 'seen'; page: number }
  | { is: 'not whole'; why: string }
  | { is: 'as wide'; canBeRead: boolean } // as the screen lets it be: that changes when a phone is turned
  | { is: 'downloaded' }

const tooLarge = 'It is too large to be read on this screen.'

export function noted(viewing: Viewing, key: string, what: Noted): Viewing {
  const { seen, notWhole, downloaded } = viewing
  const pages = seen.get(key) ?? []
  const why = notWhole.get(key) ?? []
  const because = (now: string[]) => ({ ...viewing, notWhole: new Map(notWhole).set(key, now) })
  switch (what.is) {
    case 'drawn': // again too, when the reader comes back to it: what was seen stays seen
      return pages.length === what.pages ? viewing : { ...viewing, seen: new Map(seen).set(key, Array(what.pages).fill(false)) }
    case 'seen':
      return pages[what.page] === false ? { ...viewing, seen: new Map(seen).set(key, pages.with(what.page, true)) } : viewing
    case 'not whole':
      return why.includes(what.why) ? viewing : because([...why, what.why])
    case 'as wide':
      if (what.canBeRead !== why.includes(tooLarge)) return viewing
      return because(what.canBeRead ? why.filter((one) => one !== tooLarge) : [...why, tooLarge])
    case 'downloaded':
      return downloaded.has(key) ? viewing : { ...viewing, downloaded: new Set(downloaded).add(key) }
  }
}

export type Viewed = 'viewed' | 'to view' | 'to download'

// One that can be shown whole counts when every page of it was seen, and any other when it was downloaded, to be read
// elsewhere. One that did not come, or is not the one the contract names, never does
export function howViewed(file: ShownFile, { seen, notWhole, downloaded }: Viewing): Viewed {
  if (!file.read || file.isAnother) return 'to view'
  if (!isShownHere(file) || notWhole.get(file.key)?.length) return downloaded.has(file.key) ? 'viewed' : 'to download'
  const pages = seen.get(file.key)
  return pages?.length && pages.every(Boolean) ? 'viewed' : 'to view'
}

export interface Left {
  words: string // on the button that stands where Sign will be
  next: number // which document it goes to
  page?: number // and where in it, when it is the one on the screen
}

const toTheEnd = 'View it to the end to sign'

// First what is left of the document on the screen; then the next one is the one after it, round to that one itself
export function whatIsLeft(files: ShownFile[], viewing: Viewing, at: number): Left | undefined {
  const left = files.map((file, i) => ({ i, is: howViewed(file, viewing) })).filter(({ is }) => is !== 'viewed')
  if (!left.length) return undefined
  const here = left.find(({ i }) => i === at)
  const pages = (here?.is === 'to view' && viewing.seen.get(files[at].key)) || []
  const page = pages.includes(false) ? pages.indexOf(false) : undefined
  const more = pages.filter((one) => !one).length
  if (more) return { words: pages.length > 1 ? `View ${more} more ${more === 1 ? 'page' : 'pages'} to sign` : toTheEnd, next: at, page }

  const next = left.find(({ i }) => i > at) ?? left[0]
  if (next.i === at) return { words: next.is === 'to download' ? 'Download it to sign' : toTheEnd, next: at }
  return { words: `View ${left.length} more ${left.length === 1 ? 'document' : 'documents'} to sign`, next: next.i }
}
