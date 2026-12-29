import { isPlainText } from '../people/name'
import { hasAlpha, isOneJpeg, isStillPng } from './readPicture'

// What a document is drawn as: by the ending of its signed name and its first bytes, which have to agree, and never by the type
// its sender states. It is only ever drawn, and a page or an SVG least of all
export type PreviewKind = 'pdf' | 'picture' | 'text'

interface Known {
  kind: PreviewKind
  called: string
  type?: string // of the bytes, for an <img>
  start?: string // the bytes it starts with, a character for each
  isOne?: (bytes: Uint8Array) => boolean // that picture, and nothing beside it
}

const png: Known = { kind: 'picture', called: 'a PNG picture', type: 'image/png', start: '\x89PNG\r\n\x1a\n', isOne: isStillPng }
const jpeg: Known = { kind: 'picture', called: 'a JPEG picture', type: 'image/jpeg', start: '\xff\xd8\xff', isOne: isOneJpeg }
const pdf: Known = { kind: 'pdf', called: 'a PDF', start: '%PDF-' }
const text: Known = { kind: 'text', called: 'a text' }
const byEnding: Record<string, Known> = { pdf, png, jpg: jpeg, jpeg, txt: text, md: text, csv: text }
// What a text does not start with: the three above, GIF, ZIP (and so Word), PostScript and RTF
const startsOfOthers = [png, jpeg, pdf].map((one) => one.start!).concat('GIF8', 'PK\x03\x04', '%!PS', '{\\rtf')

const knownOf = (name: string): Known | undefined => {
  const ending = name.includes('.') ? name.slice(name.lastIndexOf('.') + 1).toLowerCase() : ''
  return Object.hasOwn(byEnding, ending) ? byEnding[ending] : undefined
}
export const kindOf = (name: string): PreviewKind | undefined => knownOf(name)?.kind

// The whole file is held in memory while it is shown
export const maxShownBytes = 50 * 1024 * 1024
export const isShownHere = ({ name, size }: { name: string; size: number }): boolean => !!kindOf(name) && size <= maxShownBytes
export const maxTextBytes = 2 * 1024 * 1024

export type Content = { is: 'pdf'; blob: Blob } | { is: 'picture'; blob: Blob; hasAlpha: boolean } | { is: 'text'; text: string; cut: boolean } | { is: 'not shown'; why: string }

const startsWith = (bytes: Uint8Array, start: string) => bytes.length >= start.length && [...start].every((one, i) => one.charCodeAt(0) === bytes[i])

// What there is to draw of a document that was read
export function contentOf(name: string, bytes: Uint8Array<ArrayBuffer>): Content {
  const { kind, called, type, start, isOne } = knownOf(name)!
  if (kind === 'text' ? startsOfOthers.some((other) => startsWith(bytes, other)) : !startsWith(bytes, start!))
    return { is: 'not shown', why: `Its name says that it is ${called}, and it holds something else.` }
  if (isOne && !isOne(bytes)) return { is: 'not shown', why: 'It is cut off, or it holds more than one still picture.' }
  if (kind === 'text') return textOf(bytes)
  const blob = new Blob([bytes], { type })
  return kind === 'pdf' ? { is: kind, blob } : { is: kind, blob, hasAlpha: type === png.type && hasAlpha(bytes) }
}

// Only one that reads the same everywhere is shown
function textOf(bytes: Uint8Array): Content {
  const cut = bytes.length > maxTextBytes
  let text: string
  try {
    // Fatal, but for a character that the cut goes through
    text = new TextDecoder('utf-8', { fatal: true }).decode(cut ? bytes.subarray(0, maxTextBytes) : bytes, { stream: cut })
  } catch {
    return { is: 'not shown', why: 'It is not a text in UTF-8, so it may read differently elsewhere.' }
  }
  if (!isPlainText(text)) return { is: 'not shown', why: 'It holds characters that cannot be seen, or that turn the text around them.' }
  return { is: 'text', text, cut }
}
