import type { ReactNode } from 'react'

// The children are the question; "working" is what the confirming button says while it is at it
type Props = { id: string; confirm: string; working?: string; onConfirm: () => void; onCancel: () => void; children: ReactNode }

export function ConfirmQuestion({ id, confirm, working, onConfirm, onCancel, children }: Props) {
  return (
    <div className="confirm" role="group" aria-labelledby={id}>
      <p id={id}>{children}</p>
      <div className="actions">
        <button type="button" className="button" autoFocus disabled={!!working} onClick={onConfirm}>
          {working ?? confirm}
        </button>
        <button type="button" className="button plain" disabled={!!working} onClick={onCancel}>
          Cancel
        </button>
      </div>
    </div>
  )
}
