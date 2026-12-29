import { useEffect } from 'react'

export interface Said {
  text: string
}

// A short message after something was done that shows nowhere else. It goes by itself
export function Snackbar({ said, onGone }: { said?: Said; onGone: () => void }) {
  useEffect(() => {
    if (!said) return
    const timer = setTimeout(onGone, 5000)
    return () => clearTimeout(timer)
  }, [said, onGone])

  return (
    <div className="snackbar-place" role="status">
      {said && <div className="snackbar">{said.text}</div>}
    </div>
  )
}
