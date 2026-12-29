import { useCallback, useState } from 'react'
import type { ShownFile } from './DocumentView'
import { nothingViewed, noted, whatIsLeft, type Left, type Viewing } from './viewed'

// The documents on the screen: which one is shown, and what was viewed of them
export interface View {
  files: ShownFile[]
  at: number
  choose: (at: number) => void
  viewing: Viewing
  note: (what: keyof Viewing, key: string) => void
  left?: Left // before somebody can sign
  goToNext: () => void
  asked: number // how often the reader asked for the next one: it takes the focus then
}

export function useViewing(files: ShownFile[]): View {
  const [viewing, setViewing] = useState(nothingViewed)
  const [chosen, choose] = useState(0)
  const [asked, setAsked] = useState(0)
  const note = useCallback((what: keyof Viewing, key: string) => setViewing((before) => noted(before, what, key)), [])
  const at = Math.max(0, Math.min(chosen, files.length - 1))
  const left = whatIsLeft(files, viewing, at)
  const goToNext = () => {
    if (left) choose(left.next)
    setAsked(asked + 1)
  }
  return { files, at, choose, viewing, note, left, goToNext, asked }
}
