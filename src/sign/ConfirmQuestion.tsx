import type { ReactNode } from 'react'

// The children are the question; "working" is what the confirming button says while it is at it; "more" is what is asked
// along with it, and has the focus first; "dismiss" is the other button, for a question about cancelling
type Props = {
  id: string
  confirm: string
  dismiss?: string
  working?: string
  onConfirm: () => void
  onCancel: () => void
  more?: ReactNode
  children: ReactNode
}

export function ConfirmQuestion({ id, confirm, dismiss = 'Cancel', working, onConfirm, onCancel, more, children }: Props) {
  return (
    <div className="confirm" role="group" aria-labelledby={id}>
      <p id={id}>{children}</p>
      {more}
      <div className="actions">
        <button type="button" className="button" autoFocus={!more} disabled={!!working} onClick={onConfirm}>
          {working ?? confirm}
        </button>
        <button type="button" className="button plain" disabled={!!working} onClick={onCancel}>
          {dismiss}
        </button>
      </div>
    </div>
  )
}
