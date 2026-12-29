import { fitsCanvas, type Size } from './canvas'

// Whether a picture file is one still picture and nothing else, and shows all it holds

const shorts = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)

// The chunks of PNG's standard but those that animate, and what Apple's screenshots have beside them
const chunks = new Set(
  'IHDR PLTE IDAT IEND tRNS cHRM gAMA iCCP sBIT sRGB cICP mDCV cLLI tEXt zTXt iTXt bKGD hIST pHYs sPLT eXIf tIME iDOT'.split(' '),
)

// The names of its chunks, when it is one still picture
function chunksOf(bytes: Uint8Array): string[] | undefined {
  const view = shorts(bytes)
  const names: string[] = []
  for (let at = 8; at + 12 <= bytes.length; ) {
    const name = String.fromCharCode(...bytes.subarray(at + 4, at + 8))
    if (!chunks.has(name)) return undefined
    names.push(name)
    at += 12 + view.getUint32(at)
    if (name === 'IEND') return at === bytes.length ? names : undefined
  }
  return undefined
}

export const isStillPng = (bytes: Uint8Array): boolean => !!chunksOf(bytes)

// Whether a PNG has an alpha channel, by its type of colour, or colours that are see-through: what stands in these can read
// differently on another background, or not at all. Most have none: their pixels say (whatShinesThrough)
export const hasAlpha = (bytes: Uint8Array): boolean => ((bytes[25] ?? 0) & 4) !== 0 || !!chunksOf(bytes)?.includes('tRNS')

// Why such a picture is not shown whole, if it isn't. The pixels are red, green, blue and alpha, one after the other
export function whatShinesThrough({ width, height }: Size, pixels: () => Uint8ClampedArray): string | undefined {
  if (!fitsCanvas({ width, height })) return 'It may have parts that are see-through, and is too large to find out here.'
  const values = pixels()
  for (let i = 3; i < values.length; i += 4) if (values[i] < 255) return 'It has parts that are see-through, which can hide something on this background.'
  return undefined
}

// Up to its end mark a JPEG is parts with a length each, and after some of them the picture itself, in which 0xFF stands before
// a zero or a restart mark only
export function isOneJpeg(bytes: Uint8Array): boolean {
  const view = shorts(bytes)
  const isInPicture = (mark: number) => mark === 0 || (mark >= 0xd0 && mark <= 0xd7)
  for (let at = 2; at + 1 < bytes.length; ) {
    if (bytes[at] !== 0xff) return false
    const mark = bytes[at + 1]
    if (mark === 0xd9) return bytes.subarray(at + 2).every((byte) => byte === 0)
    if (mark === 0xff) at += 1
    else if (at + 4 > bytes.length) return false
    else {
      at += 2 + view.getUint16(at + 2)
      if (mark !== 0xda) continue
      while ((at = bytes.indexOf(0xff, at)) >= 0 && isInPicture(bytes[at + 1])) at += 2
      if (at < 0) return false
    }
  }
  return false
}
