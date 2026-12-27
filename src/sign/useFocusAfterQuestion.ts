import { useCallback, useEffect, useRef } from 'react'

type Where = 'the Sign button' | 'the signed envelope'

// The question goes away with the button that had the focus: put it where the reader goes on
export function useFocusAfterQuestion(askingOrSigning: boolean) {
  const signButton = useRef<HTMLButtonElement>(null)
  const signedBox = useRef<HTMLTextAreaElement>(null)
  const next = useRef<Where>(undefined)

  useEffect(() => {
    if (askingOrSigning || !next.current) return
    // Somebody who went on elsewhere while a long signing ran keeps their place
    if (document.activeElement === document.body)
      (next.current === 'the signed envelope' ? signedBox : signButton).current?.focus()
    next.current = undefined
  }, [askingOrSigning])

  const focusNext = useCallback((where: Where) => {
    next.current = where
  }, [])

  return { signButton, signedBox, focusNext }
}
