import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Button } from './Button'

// A few lines of something that may be long, and all of it when the reader wants: it takes no more of the screen than that
export function Folded({ children }: { children: ReactNode }) {
  const inside = useRef<HTMLDivElement>(null)
  const [isLonger, setIsLonger] = useState(false)
  const [isOpen, setIsOpen] = useState(false)
  useEffect(() => {
    const watch = new ResizeObserver(([{ target }]) => setIsLonger(target.scrollHeight > target.clientHeight + 1))
    if (!isOpen) watch.observe(inside.current!)
    return () => watch.disconnect()
  }, [isOpen, children])

  return (
    <div className="folded">
      <div ref={inside} className={isOpen ? undefined : isLonger ? 'fold cut' : 'fold'}>
        {children}
      </div>
      {(isLonger || isOpen) && (
        <Button kind="text" aria-expanded={isOpen} onClick={() => setIsOpen(!isOpen)}>
          {isOpen ? 'Show less' : 'Show all'}
        </Button>
      )}
    </div>
  )
}
