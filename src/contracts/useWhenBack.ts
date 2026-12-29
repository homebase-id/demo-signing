import { useEffect, useEffectEvent } from 'react'

// Each time the reader comes back to the page, or the browser to the network
export function useWhenBack(then: () => void) {
  const back = useEffectEvent(then)
  useEffect(() => {
    const go = () => back()
    window.addEventListener('focus', go)
    window.addEventListener('online', go)
    return () => {
      window.removeEventListener('focus', go)
      window.removeEventListener('online', go)
    }
  }, [])
}
