import { useSyncExternalStore } from 'react'

export type Page = { is: 'contracts' } | { is: 'new'; replaces?: string } | { is: 'contract'; fileId: string } | { is: 'tools' }

// The page is named after the # of the address, so Back and a reload work, and a web server serves one address only
export const linkTo = {
  contracts: '#contracts',
  new: '#new',
  replace: (fileId: string) => `#new/${fileId}`,
  contract: (fileId: string) => `#contract/${fileId}`,
  tools: '#tools',
}

export function pageOf(hash: string): Page {
  const [name, fileId] = hash.replace(/^#/, '').split('/')
  if (name === 'contract' && fileId) return { is: 'contract', fileId }
  if (name === 'new') return fileId ? { is: 'new', replaces: fileId } : { is: 'new' }
  if (name === 'tools') return { is: 'tools' }
  return { is: 'contracts' }
}

const onChange = (changed: () => void) => {
  window.addEventListener('hashchange', changed)
  return () => window.removeEventListener('hashchange', changed)
}

export const useHash = () => useSyncExternalStore(onChange, () => window.location.hash)
