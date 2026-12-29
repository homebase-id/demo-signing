import { useRef, useState } from 'react'
import { initials } from './name'
import { pictureFailed, pictureOf, useNames, useSeen } from './people'

// Somebody's public picture, and their initials until it is there or when there is none
export function Avatar({ odinId, size = 40 }: { odinId: string; size?: number }) {
  const circle = useRef<HTMLSpanElement>(null)
  const seen = useSeen(circle, odinId)
  const name = useNames().get(odinId)
  const [loaded, setLoaded] = useState(false)
  const [failed, setFailed] = useState(false)
  const picture = seen && !failed ? pictureOf(odinId) : undefined

  return (
    <span className="avatar" ref={circle} style={{ width: size, height: size, fontSize: size * 0.4 }} aria-hidden="true">
      {initials(name ?? odinId)}
      {picture && (
        <img
          src={picture}
          alt=""
          referrerPolicy="no-referrer"
          draggable={false}
          data-loaded={loaded}
          onLoad={() => setLoaded(true)}
          onError={() => {
            pictureFailed(odinId)
            setFailed(true)
          }}
        />
      )}
    </span>
  )
}
