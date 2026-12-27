import { describe, expect, it } from 'vitest'
import { canonicalJson, canonicalJsonBytes, findValueProblem, parseJson, type JsonValue } from './canonicalJson'
import { EnvelopeRefused } from './refused'
import { hex, utf8, vectorText } from './testSupport'

interface CanonicalCase {
  name: string
  source: string
  json: string
  canonical: string
  canonicalUtf8Hex: string
}

interface RefusedCase {
  name: string
  json: string
}

const vectors: { canonical: CanonicalCase[]; refused: RefusedCase[] } = JSON.parse(vectorText('canonical-json.json'))

describe('the vectors of canonical-json.json', () => {
  it('are all there', () => {
    // A vector file that lost its entries would pass the tests below with nothing tested
    expect(vectors.canonical.length).toBe(10)
    expect(vectors.refused.length).toBe(16)
    expect(vectors.canonical.filter((c) => c.source.includes('RFC 8785')).length).toBe(6)
  })

  it.each(vectors.canonical)('canonical: $name ($source)', ({ json, canonical, canonicalUtf8Hex }) => {
    const bytes = canonicalJsonBytes(parseJson(json))

    expect(new TextDecoder().decode(bytes)).toBe(canonical)
    expect(hex(bytes)).toBe(canonicalUtf8Hex)

    // The canonical text is its own canonical form
    expect(canonicalJson(parseJson(canonical))).toBe(canonical)
  })

  it.each(vectors.refused)('refused: $name', ({ json }) => {
    expect(() => parseJson(json)).toThrow(EnvelopeRefused)
  })
})

describe('writing', () => {
  it('writes values made in code the same way', () => {
    const value = {
      title: 'Salg af båd',
      pages: 12,
      bytes: 9007199254740991,
      final: true,
      draft: false,
      parties: ['odin.valhalla.com', 'thor.valhalla.com'],
      counts: [3, 1, 2],
      boat: { name: 'Skíðblaðnir', lengthMeters: 9 },
    }

    expect(canonicalJson(value)).toBe(
      '{"boat":{"lengthMeters":9,"name":"Skíðblaðnir"},"bytes":9007199254740991,"counts":[3,1,2],"draft":false,"final":true,' +
        '"pages":12,"parties":["odin.valhalla.com","thor.valhalla.com"],"title":"Salg af båd"}',
    )
  })

  it('sorts member names by code unit, not by an alphabet and not as they were put in', () => {
    expect(canonicalJson({ z: 4, å: 3, B: 2, a: 1 })).toBe('{"B":2,"a":1,"z":4,"å":3}')
    // U+FB33 is one code unit, the emoji two that start with D83D: the emoji comes first
    expect(canonicalJson({ 'דּ': 1, '😀': 2 })).toBe('{"😀":2,"דּ":1}')
  })

  it.each([
    ['a decimal', 1.5],
    ['not a number', NaN],
    ['infinity', Infinity],
    ['a big integer', 5n],
    ['a date', new Date(0)],
    ['bytes', new Uint8Array([1])],
    ['a map', new Map([['a', 'b']])],
    ['a function', () => 1],
    ['a symbol', Symbol('a')],
    ['null', null],
    ['undefined', undefined],
  ])('refuses %s', (_, value) => {
    expect(() => canonicalJson({ value })).toThrow(EnvelopeRefused)
    expect(() => canonicalJson([value])).toThrow(EnvelopeRefused)
    expect(findValueProblem([value])).toBeDefined()
  })

  it('does not write a member that has no value', () => {
    expect(() => canonicalJson({ role: null })).toThrow(/left out/)
    expect(() => canonicalJson({ role: undefined })).toThrow(/left out/)
    expect(() => canonicalJson(null)).toThrow(EnvelopeRefused)
    expect(() => canonicalJson([, 1])).toThrow(EnvelopeRefused) // eslint-disable-line no-sparse-arrays
  })

  it('refuses a number beyond the range', () => {
    expect(canonicalJson([9007199254740991, -9007199254740991])).toBe('[9007199254740991,-9007199254740991]')
    expect(() => canonicalJson([9007199254740992])).toThrow(EnvelopeRefused)
    expect(() => canonicalJson([-9007199254740992])).toThrow(EnvelopeRefused)
    expect(() => canonicalJson([1e21])).toThrow(EnvelopeRefused)
  })

  it('writes minus zero as 0', () => {
    expect(canonicalJson([-0, 0])).toBe('[0,0]')
  })

  it('refuses half of a surrogate pair', () => {
    const high = '\ud83d'
    const low = '\ude00'

    expect(Array.from(canonicalJsonBytes(high + low))).toEqual([0x22, 0xf0, 0x9f, 0x98, 0x80, 0x22])
    expect(() => canonicalJson(high)).toThrow(EnvelopeRefused)
    expect(() => canonicalJson(low + high)).toThrow(EnvelopeRefused)
    expect(() => canonicalJson({ ['a' + low]: 1 })).toThrow(EnvelopeRefused)
  })
})

describe('reading', () => {
  it('gives text, whole numbers, true/false, objects and lists', () => {
    expect(parseJson('{"text":"a","number":7,"yes":true,"no":false,"object":{"inner":{"deep":"x"}},"list":[1,"two",[3]]}')).toEqual({
      text: 'a',
      number: 7,
      yes: true,
      no: false,
      object: { inner: { deep: 'x' } },
      list: [1, 'two', [3]],
    })
  })

  it('reads a whole number written another way as the same number', () => {
    expect(canonicalJson(parseJson('[2.0,-7.0,1e3,-0,1234567,1e-400]'))).toBe('[2,-7,1000,0,1234567,0]')
    expect(Object.is(parseJson('-0'), 0)).toBe(true)
    expect(parseJson('[1,5]')).toEqual([1, 5])
  })

  it('refuses half of a surrogate pair, written out or as an escape', () => {
    const high = '\ud83d'
    const low = '\ude00'

    expect(parseJson(`"${high}${low}"`)).toBe(high + low)
    expect(parseJson('"\\ud83d\\ude00"')).toBe(high + low)
    for (const json of [`"${high}"`, `["a${low}"]`, `{"${low}${high}":1}`, '"\\ud83d"', '"\\ude00\\ud83d"', '{"\\ud83d":1}'])
      expect(() => parseJson(json), json).toThrow(EnvelopeRefused)
  })

  it.each([
    ['nothing', ''],
    ['whitespace alone', ' \n'],
    ['an object that does not end', '{'],
    ['a text that does not end', '"a'],
    ['two values', '1 2'],
    ['a number with a leading zero', '[01]'],
    ['a number with a plus', '[+1]'],
    ['a number that ends in a point', '[1.]'],
    ['a number that starts with a point', '[.5]'],
    ['hex', '[0x10]'],
    ['NaN', '[NaN]'],
    ['single quotes', "['a']"],
    ['a name without quotes', '{a:1}'],
    ['a line break in a text', '"a\nb"'],
    ['a tab in a text', '"a\tb"'],
    ['an escape JSON does not have', '"\\x41"'],
    ['a short \\u escape', '"\\u12"'],
    ['a comma after the last item', '[1,]'],
    ['a comma alone', '[,]'],
    ['a block comment', '/* a */ 1'],
    ['a byte order mark in front', '﻿{}'],
    ['a no-break space between tokens', '[1, 2]'],
    ['True', 'True'],
  ])('refuses %s as not JSON', (_, json) => {
    expect(() => parseJson(json)).toThrow(/^Not JSON/)
  })

  it('says what is not JSON before it says which value is not allowed', () => {
    expect(() => parseJson('{"a":null,}')).toThrow(/^Not JSON/)
    expect(() => parseJson('{"a":null}')).toThrow('$.a is null; a member without a value is left out')
    expect(() => parseJson('{"a":[1,{"b":1.5}]}')).toThrow('$.a[1].b is 1.5: a number has to be whole')
    expect(() => parseJson('{"a":{"b":1,"b":1}}')).toThrow('$.a has the member b twice')
  })

  it('keeps a member named __proto__ as a member', () => {
    const read = parseJson('{"__proto__":{"a":1},"constructor":"c","b":2}')

    expect(canonicalJson(read)).toBe('{"__proto__":{"a":1},"b":2,"constructor":"c"}')
    expect(Object.getPrototypeOf(read)).toBe(Object.prototype)
    expect(() => parseJson('{"__proto__":1,"__proto__":2}')).toThrow(/twice/)
  })

  it('takes UTF-8 and nothing else when it is given bytes', () => {
    expect(parseJson(utf8('{"navn":"Smørrebrød"}'))).toEqual({ navn: 'Smørrebrød' })

    const notUtf8 = utf8('{"note":"?"}')
    notUtf8[notUtf8.indexOf(0x3f)] = 0xff
    expect(() => parseJson(notUtf8)).toThrow(EnvelopeRefused)

    // half of a surrogate pair as three bytes, a character in more bytes than it needs, a byte order mark
    for (const bytes of [
      [0x22, 0xed, 0xa0, 0x80, 0x22],
      [0x22, 0xc0, 0xaf, 0x22],
      [0xef, 0xbb, 0xbf, 0x7b, 0x7d],
    ])
      expect(() => parseJson(new Uint8Array(bytes)), hex(new Uint8Array(bytes))).toThrow(EnvelopeRefused)
  })
})

//
// Objects and lists are nested at most 64 levels, the value written or read being level 1. A writer refuses
// exactly what a reader refuses.
//

function nested(levels: number, lists: boolean, innermost: JsonValue): JsonValue {
  let value = innermost
  for (let i = 0; i < levels; i++) value = lists ? [value] : { a: value }
  return value
}

const innermostValues: [string, () => JsonValue, boolean][] = [
  ['a text', () => 'x', false],
  ['an object', () => ({}), true],
  ['a list', () => [], true],
]

describe.each([
  ['lists', true],
  ['objects', false],
])('nesting of %s', (_, lists) => {
  it.each(innermostValues)('writes and reads the deepest nesting, around %s', (_, innermost, isContainer) => {
    // The innermost object or list of them all is on level 64
    const value = nested(isContainer ? 63 : 64, lists, innermost())

    expect(findValueProblem(value)).toBeUndefined()
    const json = canonicalJson(value)
    expect(canonicalJson(parseJson(json))).toBe(json)
  })

  it.each(innermostValues)('refuses one level deeper, around %s', (_, innermost, isContainer) => {
    const deepest = nested(isContainer ? 63 : 64, lists, innermost())
    const value = nested(1, lists, deepest)

    expect(findValueProblem(value)).toContain('64 levels')
    expect(() => canonicalJson(value)).toThrow(EnvelopeRefused)

    // As another implementation would write it
    const json = (lists ? '[' : '{"a":') + canonicalJson(deepest) + (lists ? ']' : '}')
    expect(() => parseJson(json)).toThrow(EnvelopeRefused)
  })
})
