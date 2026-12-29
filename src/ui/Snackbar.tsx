import { useEffect } from 'react'

// A short message after something was done that shows nowhere else, over the bar it is in. It goes by itself
export function Snackbar({ said, onGone }: { said?: string; onGone: () => void }) {
  useEffect(() => {
    if (!said) return
    const timer = setTimeout(onGone, 5000)
    return () => clearTimeout(timer)
  }, [said, onGone])

  return (
    <div className="snackbar-place" role="status">
      {said && <div className="snackbar">{said}</div>}
    </div>
  )
}
