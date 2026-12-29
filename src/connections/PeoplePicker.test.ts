import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useNames } from '../people/people'
import { PeoplePicker } from './PeoplePicker'

const sam = 'sam.dotyou.cloud'
vi.mock('../people/people', async (importOriginal) => {
  const people = await importOriginal<typeof import('../people/people')>()
  return { ...people, useNames: vi.fn(people.useNames) }
})
afterEach(() => {
  vi.mocked(useNames).mockReset()
})

// Before the connections have come, which is what a page shows first
const drawn = () => {
  const nothing = () => {}
  const props = { identity: 'frodo.dotyou.cloud', expected: new Set([sam]), refused: {}, onPicked: nothing, onRefused: nothing, onSignInEnded: nothing }
  return renderToStaticMarkup(createElement(PeoplePicker, { ...props, picked: [{ odinId: sam, answer: { is: 'not reached' } }] }))
}

describe('somebody who is picked', () => {
  it('can be removed also while there is no list of connections', () => {
    vi.mocked(useNames).mockReturnValue(new Map())

    expect(drawn()).toContain(`aria-label="Remove ${sam}"`)
  })

  it('stands there with their domain, whatever they call themselves', () => {
    vi.mocked(useNames).mockReturnValue(new Map([[sam, 'frodo.dotyou.cloud']]))

    expect(drawn()).toMatch(/<bdi>frodo\.dotyou\.cloud<\/bdi><span class="chip-domain">sam\.dotyou\.cloud<\/span>/)
  })
})
