import { EnvelopeRefused } from './refused'

// There is no null and there are no decimals
export type JsonValue = string | number | boolean | JsonValue[] | JsonObject

export interface JsonObject {
  [name: string]: JsonValue
}

// 2 to the 53rd less one: within it every whole number is a double of its own
export const maxNumber = Number.MAX_SAFE_INTEGER

// Objects and lists, one inside the other. The value written or read is level 1
const maxDepth = 64

const allowedValues = 'the values allowed are text, whole numbers, true/false, objects and lists'

export function canonicalJson(value: unknown): string {
  const out: string[] = []
  write(out, value, '$', 1)
  return out.join('')
}

export function canonicalJsonBytes(value: unknown): Uint8Array {
  return new TextEncoder().encode(canonicalJson(value))
}

export function findValueProblem(value: unknown): string | undefined {
  try {
    write([], value, '$', 1)
    return undefined
  } catch (e) {
    if (e instanceof EnvelopeRefused) return e.message
    throw e
  }
}

export function parseJson(json: string | Uint8Array): JsonValue {
  const text = typeof json === 'string' ? json : decodeUtf8(json)
  if (hasHalfSurrogatePair(text))
    throw new EnvelopeRefused('Not JSON: the text is not valid Unicode (half of a surrogate pair)')

  return read(scan(text), '$')
}

// ignoreBOM keeps a byte order mark in the text, where it is then no JSON
export function decodeUtf8(bytes: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
  } catch {
    throw new EnvelopeRefused('Not JSON: the bytes are not valid UTF-8')
  }
}

function write(out: string[], value: unknown, path: string, level: number): void {
  if (value === null || value === undefined)
    throw new EnvelopeRefused(`${path} has no value; a member without a value is left out, ${allowedValues}`)

  if (typeof value === 'string') {
    writeText(out, value, path)
    return
  }
  if (typeof value === 'boolean') {
    out.push(value ? 'true' : 'false')
    return
  }
  if (typeof value === 'number') {
    writeNumber(out, value, path)
    return
  }
  if (typeof value !== 'object') throw new EnvelopeRefused(`${path} is a ${typeof value}; ${allowedValues}`)

  if (Array.isArray(value)) {
    throwIfTooDeep(level, path)
    out.push('[')
    for (let i = 0; i < value.length; i++) {
      if (i > 0) out.push(',')
      write(out, value[i], `${path}[${i}]`, level + 1)
    }
    out.push(']')
    return
  }

  const prototype = Object.getPrototypeOf(value)
  if (prototype !== Object.prototype && prototype !== null)
    throw new EnvelopeRefused(`${path} is a ${prototype.constructor?.name ?? 'object of another kind'}; ${allowedValues}`)

  throwIfTooDeep(level, path)
  out.push('{')
  // RFC 8785 section 3.2.3: by the UTF-16 code units of the names, which is how sort() compares text
  const names = Object.keys(value).sort()
  names.forEach((name, i) => {
    if (i > 0) out.push(',')
    writeText(out, name, path)
    out.push(':')
    write(out, (value as Record<string, unknown>)[name], `${path}.${name}`, level + 1)
  })
  out.push('}')
}

function throwIfTooDeep(level: number, path: string): void {
  if (level > maxDepth) throw new EnvelopeRefused(`${path} is nested deeper than ${maxDepth} levels`)
}

function writeNumber(out: string[], number: number, path: string): void {
  if (!Number.isInteger(number) || Math.abs(number) > maxNumber) throw new EnvelopeRefused(notWhole(path, String(number)))

  out.push(number === 0 ? '0' : String(number)) // minus zero is 0
}

const notWhole = (path: string, raw: string) =>
  `${path} is ${raw}: a number has to be whole and within plus or minus ${maxNumber}`

const escapes: Record<string, string> = {
  '"': '\\"',
  '\\': '\\\\',
  '\b': '\\b',
  '\t': '\\t',
  '\n': '\\n',
  '\f': '\\f',
  '\r': '\\r',
}

// RFC 8785 section 3.2.2.2
function writeText(out: string[], text: string, path: string): void {
  if (hasHalfSurrogatePair(text))
    throw new EnvelopeRefused(`${path} holds text that is not valid Unicode (half of a surrogate pair)`)

  let written = '"'
  for (let i = 0; i < text.length; i++) {
    const character = text[i]
    if (character in escapes) written += escapes[character]
    else if (character < ' ') written += '\\u' + character.charCodeAt(0).toString(16).padStart(4, '0')
    else written += character
  }
  out.push(written + '"')
}

function hasHalfSurrogatePair(text: string): boolean {
  for (let i = 0; i < text.length; i++) {
    const unit = text.charCodeAt(i)
    if (unit < 0xd800 || unit > 0xdfff) continue

    const next = text.charCodeAt(i + 1)
    if (unit > 0xdbff || !(next >= 0xdc00 && next <= 0xdfff)) return true
    i++
  }
  return false
}

// Reading takes the whole text as JSON first, so a text that is no JSON is refused as that, whatever it holds

type Scanned =
  | { kind: 'text'; text: string }
  | { kind: 'number'; raw: string }
  | { kind: 'literal'; value: boolean | null }
  | { kind: 'list'; items: Scanned[] }
  | { kind: 'object'; members: [name: string, value: Scanned][] }

const literals: [string, boolean | null][] = [
  ['true', true],
  ['false', false],
  ['null', null],
]

const numberSpelling = /-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?/y

const escaped: Record<string, string> = { '"': '"', '\\': '\\', '/': '/', b: '\b', f: '\f', n: '\n', r: '\r', t: '\t' }

function scan(json: string): Scanned {
  let at = 0

  const notJson = (what: string) => new EnvelopeRefused(`Not JSON: ${what} at position ${at}`)

  const skipWhitespace = () => {
    while (at < json.length && ' \t\n\r'.includes(json[at])) at++
  }

  const expect = (character: string) => {
    if (json[at] !== character) throw notJson(`expected ${character}`)
    at++
  }

  const scanText = (): string => {
    expect('"')
    let text = ''
    for (;;) {
      if (at >= json.length) throw notJson('a text does not end')
      const character = json[at++]
      if (character === '"') return text
      if (character < ' ') throw notJson('a control character in a text')
      if (character !== '\\') {
        text += character
        continue
      }

      const escape = json[at++]
      if (escape === 'u') {
        const hex = json.slice(at, at + 4)
        if (!/^[0-9a-fA-F]{4}$/.test(hex)) throw notJson('an escape that is not \\u and four hex digits')
        text += String.fromCharCode(parseInt(hex, 16))
        at += 4
      } else if (escape !== undefined && escape in escaped) {
        text += escaped[escape]
      } else {
        throw notJson('an escape JSON does not have')
      }
    }
  }

  const scanValue = (level: number): Scanned => {
    skipWhitespace()
    const character = json[at]

    if (character === '"') return { kind: 'text', text: scanText() }

    if (character === '{' || character === '[') {
      if (level > maxDepth) throw notJson(`nested deeper than ${maxDepth} levels`)
      return character === '{' ? scanObject(level) : scanList(level)
    }

    for (const [spelling, value] of literals) {
      if (json.startsWith(spelling, at)) {
        at += spelling.length
        return { kind: 'literal', value }
      }
    }

    numberSpelling.lastIndex = at
    const number = numberSpelling.exec(json)
    if (!number) throw notJson(at < json.length ? 'no value starts like this' : 'the text ends where a value belongs')
    at += number[0].length
    return { kind: 'number', raw: number[0] }
  }

  const scanObject = (level: number): Scanned => {
    const members: [string, Scanned][] = []
    at++
    skipWhitespace()
    if (json[at] === '}') {
      at++
      return { kind: 'object', members }
    }

    for (;;) {
      skipWhitespace()
      const name = scanText()
      skipWhitespace()
      expect(':')
      members.push([name, scanValue(level + 1)])
      skipWhitespace()
      if (json[at] === '}') {
        at++
        return { kind: 'object', members }
      }
      expect(',')
    }
  }

  const scanList = (level: number): Scanned => {
    const items: Scanned[] = []
    at++
    skipWhitespace()
    if (json[at] === ']') {
      at++
      return { kind: 'list', items }
    }

    for (;;) {
      items.push(scanValue(level + 1))
      skipWhitespace()
      if (json[at] === ']') {
        at++
        return { kind: 'list', items }
      }
      expect(',')
    }
  }

  const value = scanValue(1)
  skipWhitespace()
  if (at < json.length) throw notJson('something follows the value')
  return value
}

function read(scanned: Scanned, path: string): JsonValue {
  switch (scanned.kind) {
    case 'object': {
      const members: JsonObject = {}
      for (const [name, value] of scanned.members) {
        readText(name, path)
        if (Object.hasOwn(members, name)) throw new EnvelopeRefused(`${path} has the member ${name} twice`)
        // not an assignment: a member named __proto__ is a member like any other
        Object.defineProperty(members, name, {
          value: read(value, `${path}.${name}`),
          enumerable: true,
          writable: true,
          configurable: true,
        })
      }
      return members
    }

    case 'list':
      return scanned.items.map((item, i) => read(item, `${path}[${i}]`))

    case 'text':
      return readText(scanned.text, path)

    case 'number':
      return readNumber(scanned.raw, path)

    case 'literal':
      if (scanned.value === null)
        throw new EnvelopeRefused(`${path} is null; a member without a value is left out, ${allowedValues}`)
      return scanned.value
  }
}

// Half of a surrogate pair gets this far only as an escape
function readText(text: string, path: string): string {
  if (hasHalfSurrogatePair(text)) throw new EnvelopeRefused(`${path} holds text that is not valid Unicode`)
  return text
}

// A number is read as a browser reads it, as an IEEE 754 double: 2, 2.0 and 20e-1 are the same number
function readNumber(raw: string, path: string): number {
  const number = Number(raw)
  if (!Number.isInteger(number) || Math.abs(number) > maxNumber) throw new EnvelopeRefused(notWhole(path, raw))

  return number === 0 ? 0 : number
}
