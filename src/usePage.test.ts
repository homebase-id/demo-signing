import { describe, expect, it } from 'vitest'
import { linkTo, pageOf } from './usePage'

describe('the page an address names', () => {
  it('is the one its link was made for', () => {
    expect(pageOf(linkTo.contracts)).toEqual({ is: 'contracts' })
    expect(pageOf(linkTo.new)).toEqual({ is: 'new' })
    expect(pageOf(linkTo.replace('a-file-id'))).toEqual({ is: 'new', replaces: 'a-file-id' })
    expect(pageOf(linkTo.demo)).toEqual({ is: 'demo' })
    expect(pageOf(linkTo.contract({ from: 'frodo.dotyou.cloud', uniqueId: 'an-id' }))).toEqual({ is: 'contract', from: 'frodo.dotyou.cloud', uniqueId: 'an-id' })
  })

  it.each(['', '#', '#contract', '#contract/an-id', '#something'])('is the list for %j', (hash) => {
    expect(pageOf(hash)).toEqual({ is: 'contracts' })
  })
})
