import { useEffect, useEffectEvent, useSyncExternalStore } from 'react'

export type Page = { is: 'contracts' } | { is: 'new'; replaces?: string } | { is: 'contract'; fileId: string } | { is: 'demo' }

// The page is named after the # of the address, so Back and a reload work, and a web server serves one address only
export const linkTo = {
  contracts: '#contracts',
  new: '#new',
  replace: (fileId: string) => `#new/${fileId}`,
  contract: (fileId: string) => `#contract/${fileId}`,
  demo: '#demo',
}

export function pageOf(hash: string): Page {
  const [name, fileId] = hash.replace(/^#/, '').split('/')
  if (name === 'contract' && fileId) return { is: 'contract', fileId }
  if (name === 'new') return fileId ? { is: 'new', replaces: fileId } : { is: 'new' }
  if (name === 'demo') return { is: 'demo' }
  return { is: 'contracts' }
}

// What a page says when somebody wants to leave it, for another one or with Back: false keeps them there
type Guard = (wanted: string) => boolean
let guard: Guard | undefined
let shown: string | undefined
const hashNow = () => (shown ??= window.location.hash)

const onChange = (changed: () => void) => {
  const go = () => {
    const wanted = window.location.hash
    if (wanted !== hashNow() && guard && !guard(wanted)) {
      // The address has changed already: it is put back, and nothing on the page changes
      window.history.pushState(null, '', hashNow() || window.location.pathname)
      return
    }
    shown = wanted
    changed()
  }
  window.addEventListener('hashchange', go)
  return () => window.removeEventListener('hashchange', go)
}

export const useHash = () => useSyncExternalStore(onChange, hashNow)

// Goes there without asking the page
export function goTo(hash: string) {
  guard = undefined
  window.location.hash = hash
}

// While it guards, onLeave is asked first, and closing the tab asks too, in the browser's own words
export function useLeaveGuard(guards: boolean, onLeave: Guard) {
  const asked = useEffectEvent(onLeave)
  useEffect(() => {
    if (!guards) return
    const mine: Guard = (wanted) => asked(wanted)
    guard = mine
    const closing = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', closing)
    return () => {
      if (guard === mine) guard = undefined
      window.removeEventListener('beforeunload', closing)
    }
  }, [guards])
}
