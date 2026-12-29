import type { ReactNode } from 'react'
import { Button } from '../ui/Button'
import { Dialog } from '../ui/Dialog'

type Props = {
  title: string
  keep: string // the button that does nothing
  label?: string // of what can be written with it: nothing when there is none
  most?: number
  written: string
  onWrite: (text: string) => void
  busy: boolean
  why: ReactNode // it was not done
  onDismiss: () => void
  button: (busy: boolean) => ReactNode
  children: ReactNode
}

// A question, with a text that goes along with the answer or without one
export function WriteAndDo({ title, keep, label, most, written, onWrite, busy, why, onDismiss, button, children }: Props) {
  return (
    <Dialog
      title={title}
      form={!!label}
      dismissible={!busy}
      onDismiss={onDismiss}
      buttons={
        <>
          <Button kind="text" disabled={busy} onClick={onDismiss}>
            {keep}
          </Button>
          {button(busy)}
        </>
      }
    >
      <p>{children}</p>
      {label && (
        <div className="field">
          <label htmlFor="written">{label}</label>
          <textarea id="written" rows={3} maxLength={most} autoFocus readOnly={busy} value={written} onChange={(e) => onWrite(e.target.value)} />
        </div>
      )}
      {why}
    </Dialog>
  )
}
