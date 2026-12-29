import { describe, expect, it } from 'vitest'
import { readAgain } from './reading'

describe('a document that the reader asks for again', () => {
  it('is read once more when it failed, each time, and not while it is read or when it is there', () => {
    const once = readAgain({ is: 'not read', line: 'frodo.dotyou.cloud was not reached', tries: 0 })

    expect(once).toEqual({ is: 'reading', tries: 1 })
    expect(readAgain(once)).toBe(once)
    expect(readAgain({ is: 'not read', line: 'again', tries: 1 })).toEqual({ is: 'reading', tries: 2 })
    const here = { is: 'here' as const, content: { is: 'text' as const, text: 'a', cut: false }, tries: 0 }
    expect(readAgain(here)).toBe(here)
  })
})
