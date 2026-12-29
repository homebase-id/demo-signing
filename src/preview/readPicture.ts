// Whether a picture file is one still picture and nothing else

const shorts = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)

// The chunks of PNG's standard but those that animate, and what Apple's screenshots have beside them
const chunks = new Set(
  'IHDR PLTE IDAT IEND tRNS cHRM gAMA iCCP sBIT sRGB cICP mDCV cLLI tEXt zTXt iTXt bKGD hIST pHYs sPLT eXIf tIME iDOT'.split(' '),
)

export function isStillPng(bytes: Uint8Array): boolean {
  const view = shorts(bytes)
  for (let at = 8; at + 12 <= bytes.length; ) {
    const name = String.fromCharCode(...bytes.subarray(at + 4, at + 8))
    if (!chunks.has(name)) return false
    at += 12 + view.getUint32(at)
    if (name === 'IEND') return at === bytes.length
  }
  return false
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
