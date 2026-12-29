import { useCallback, useState } from 'react'
import type { Asked, ShownFile } from './DocumentView'
import { nothingViewed, noted, whatIsLeft, type Left, type Noted, type Viewing } from './viewed'

// The documents on the screen: which one is shown, and what was viewed of them
export interface View {
  files: ShownFile[]
  at: number
  choose: (at: number) => void
  viewing: Viewing
  note: (key: string, what: Noted) => void
  left?: Left // before somebody can sign
  goToNext: () => void
  asked: Asked // for the next one: it takes the focus then
}

export function useViewing(files: ShownFile[]): View {
  const [viewing, setViewing] = useState(nothingViewed)
  const [chosen, choose] = useState(0)
  const [asked, setAsked] = useState<Asked>({ times: 0 })
  const note = useCallback((key: string, what: Noted) => setViewing((before) => noted(before, key, what)), [])
  const at = Math.max(0, Math.min(chosen, files.length - 1))
  const left = whatIsLeft(files, viewing, at)
  const goToNext = () => {
    if (left) choose(left.next)
    setAsked({ times: asked.times + 1, page: left?.page })
  }
  return { files, at, choose, viewing, note, left, goToNext, asked }
}
