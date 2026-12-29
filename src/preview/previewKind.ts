import { typeToOpen } from '../contracts/openContract'

// How a document is shown in place. It comes from somebody else, so it is only ever drawn: a PDF on a canvas, a picture as
// an <img>, a text as text. Nothing else is shown, and a page or an SVG least of all
export type PreviewKind = 'pdf' | 'image' | 'text'

const kindOf: Record<string, PreviewKind> = { 'application/pdf': 'pdf', 'image/png': 'image', 'image/jpeg': 'image', 'text/plain;charset=utf-8': 'text' }

// For a file whose type its sender's browser did not know, as WebDrop's preview has it
const typeOfName: Record<string, string> = { pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', txt: 'text/plain' }

export interface Preview {
  kind: PreviewKind
  type: string
}

export function previewOf({ name, type }: { name: string; type: string }): Preview | undefined {
  const given = type.split(';')[0].trim().toLowerCase()
  const ending = name.slice(name.lastIndexOf('.') + 1).toLowerCase()
  const guessed = Object.hasOwn(typeOfName, ending) && name.includes('.') ? typeOfName[ending] : ''
  const opensAs = typeToOpen({ type: given && given !== 'application/octet-stream' ? given : guessed })
  return opensAs === undefined ? undefined : { kind: kindOf[opensAs], type: opensAs }
}

// The whole file is held in memory while it is shown
export const maxShownBytes = 50 * 1024 * 1024
// Whether it is drawn here at all: of a long one that may be a part
export const isShownHere = (file: { name: string; type: string; size: number }): boolean => !!previewOf(file) && file.size <= maxShownBytes
export const maxTextBytes = 2 * 1024 * 1024

// A cut inside a character becomes a replacement character
export function textToShow(bytes: Uint8Array): { text: string; cut: boolean } {
  const cut = bytes.length > maxTextBytes
  return { text: new TextDecoder().decode(cut ? bytes.subarray(0, maxTextBytes) : bytes), cut }
}
