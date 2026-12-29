import { isValidElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { Boundary } from './Boundary'

describe('what stands around a part of the page', () => {
  const around = (of: string) => new Boundary({ of, children: 'the part' })

  it('is nothing to see until the part fails; then it says so, and offers to try again', () => {
    const boundary = around('review')
    expect(boundary.render()).toBe('the part')

    boundary.state = Boundary.getDerivedStateFromError()

    const instead = boundary.render()
    expect(isValidElement(instead) && renderToStaticMarkup(instead)).toMatch(/This cannot be shown.*Try again/)
  })

  it('starts anew with another part, and not with the same one', () => {
    const boundary = around('message')
    boundary.state = { failed: true }
    boundary.setState = vi.fn()

    boundary.componentDidUpdate({ of: 'message', children: '' })
    expect(boundary.setState).not.toHaveBeenCalled()
    boundary.componentDidUpdate({ of: 'review', children: '' })
    expect(boundary.setState).toHaveBeenCalledWith({ failed: false })
  })
})
