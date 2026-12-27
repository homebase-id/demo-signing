const standardAlphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
const urlAlphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'

function encode(bytes: Uint8Array, alphabet: string, padded: boolean): string {
  let text = ''
  for (let i = 0; i < bytes.length; i += 3) {
    const left = bytes.length - i
    const group = (bytes[i] << 16) | ((left > 1 ? bytes[i + 1] : 0) << 8) | (left > 2 ? bytes[i + 2] : 0)
    text += alphabet[group >> 18] + alphabet[(group >> 12) & 63]
    text += left > 1 ? alphabet[(group >> 6) & 63] : padded ? '=' : ''
    text += left > 2 ? alphabet[group & 63] : padded ? '=' : ''
  }
  return text
}

// The text is part of what is signed, so only the one spelling of the bytes is read: undefined for any other
function decode(text: string, alphabet: string, padded: boolean): Uint8Array | undefined {
  const digits = padded ? text.replace(/={1,2}$/, '') : text
  const bytes = new Uint8Array(Math.floor((digits.length * 3) / 4))
  let bits = 0
  let bitCount = 0
  let at = 0
  for (const character of digits) {
    const digit = alphabet.indexOf(character)
    if (digit < 0) return undefined
    bits = ((bits << 6) | digit) & 0xffff
    bitCount += 6
    if (bitCount >= 8) {
      bitCount -= 8
      bytes[at++] = (bits >> bitCount) & 0xff
    }
  }
  return encode(bytes, alphabet, padded) === text ? bytes : undefined
}

export const encodeBase64 = (bytes: Uint8Array) => encode(bytes, standardAlphabet, true)

export const decodeBase64 = (text: string) => decode(text, standardAlphabet, true)

export const encodeBase64Url = (bytes: Uint8Array) => encode(bytes, urlAlphabet, false)

export const decodeBase64Url = (text: string) => decode(text, urlAlphabet, false)
