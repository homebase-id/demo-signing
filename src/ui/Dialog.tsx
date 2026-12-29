import { useId, useLayoutEffect, useRef, type ReactNode } from 'react'

type Props = {
  title: string
  form?: boolean // it holds something to fill in: from the bottom of a phone's screen, in the middle of a wider one
  dismissible?: boolean // not while its work runs
  onDismiss: () => void
  buttons: ReactNode
  children: ReactNode
}

// The browser's own dialog keeps the focus inside, closes on Escape, and gives the focus back to what opened it
export function Dialog({ title, form, dismissible = true, onDismiss, buttons, children }: Props) {
  const id = useId()
  const dialog = useRef<HTMLDialogElement>(null)

  // Before the element goes away: only a dialog that is closed gives the focus back
  useLayoutEffect(() => {
    const shown = dialog.current!
    shown.showModal()
    return () => shown.close()
  }, [])

  return (
    <dialog
      ref={dialog}
      className={form ? 'dialog sheet' : 'dialog'}
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-text`}
      onCancel={(e) => {
        e.preventDefault()
        if (dismissible) onDismiss()
      }}
      // Outside its box: a click there is one on the dialog itself
      onMouseDown={(e) => e.target === e.currentTarget && dismissible && onDismiss()}
    >
      <div className="dialog-box">
        <h2 id={`${id}-title`}>{title}</h2>
        <div id={`${id}-text`} className="dialog-text">
          {children}
        </div>
        <div className="dialog-buttons">{buttons}</div>
      </div>
    </dialog>
  )
}
