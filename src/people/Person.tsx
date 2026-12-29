import type { ReactNode } from 'react'
import { Avatar } from './Avatar'
import { useNames } from './people'

// Picture, name, and always the domain with it: the name is what they call themselves, the domain is what signs
export function Person({ odinId, size = 40, you, children }: { odinId: string; size?: number; you?: boolean; children?: ReactNode }) {
  const name = useNames().get(odinId)
  return (
    <span className="person">
      <Avatar odinId={odinId} size={size} />
      <span className="person-text">
        <span className="person-name">
          <bdi>{name ?? odinId}</bdi>
          {you && ' (you)'}
        </span>
        {name && <span className="person-domain">{odinId}</span>}
        {children}
      </span>
    </span>
  )
}

// In a line of text
export function PersonName({ odinId }: { odinId: string }) {
  const name = useNames().get(odinId)
  return (
    <span className="who">
      {name ? (
        <>
          <bdi>{name}</bdi> ({odinId})
        </>
      ) : (
        odinId
      )}
    </span>
  )
}
