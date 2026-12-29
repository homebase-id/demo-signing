import { expect, it } from 'vitest'
import { inTurn } from './inTurn'

it('runs one after the other, in the order asked, also after one that failed', async () => {
  const seen: string[] = []
  const work = (name: string, fails = false) => async () => {
    seen.push(`${name} starts`)
    await new Promise((resolve) => setTimeout(resolve, 5))
    seen.push(`${name} ends`)
    if (fails) throw new Error(name)
    return name
  }

  const [one, two, three] = [inTurn(work('one')), inTurn(work('two', true)), inTurn(work('three'))]

  await expect(two).rejects.toThrow('two')
  expect(await Promise.all([one, three])).toEqual(['one', 'three'])
  expect(seen).toEqual(['one starts', 'one ends', 'two starts', 'two ends', 'three starts', 'three ends'])
})
