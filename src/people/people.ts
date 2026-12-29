import { useEffect, useState, useSyncExternalStore, type RefObject } from 'react'
import { isDomainName } from '../auth/installRequest'
import { shownName } from './name'

// The public names of the people on the screen. Each is asked of their own identity, once a page load: also one that gave
// none is not asked again

let known: ReadonlyMap<string, string> = new Map()
const asked = new Set<string>()
const listeners = new Set<() => void>()
const subscribe = (changed: () => void) => {
  listeners.add(changed)
  return () => listeners.delete(changed)
}

// By domain, those that are known so far
export const useNames = () => useSyncExternalStore(subscribe, () => known, () => known)

// Who is on a contract is what its sender wrote: only a domain name is asked anything
async function askName(odinId: string): Promise<void> {
  if (asked.has(odinId) || !isDomainName(odinId)) return
  asked.add(odinId)
  const { GetProfileCard } = await import('@homebase-id/js-lib/public')
  const name = shownName((await GetProfileCard(odinId))?.name, odinId)
  if (!name) return
  known = new Map(known).set(odinId, name)
  for (const changed of listeners) changed()
}

// The pictures that did not load: the browser would ask for them again with every new <img>
const withoutPicture = new Set<string>()
export const pictureFailed = (odinId: string) => void withoutPicture.add(odinId)
export const pictureOf = (odinId: string) =>
  isDomainName(odinId) && !withoutPicture.has(odinId) ? `https://${odinId}/pub/image` : undefined

// Whether the element has been on the screen; the name of the person it is for is asked for then
export function useSeen(element: RefObject<Element | null>, odinId: string): boolean {
  const [seen, setSeen] = useState(false)

  useEffect(() => {
    if (seen || !element.current) return
    const watch = new IntersectionObserver((entries) => entries.some((entry) => entry.isIntersecting) && setSeen(true))
    watch.observe(element.current)
    return () => watch.disconnect()
  }, [element, seen])

  useEffect(() => {
    if (seen) askName(odinId).catch((e) => console.warn(`The name of ${odinId} was not fetched`, e))
  }, [seen, odinId])

  return seen
}
