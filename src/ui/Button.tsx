import type { ButtonHTMLAttributes, MouseEvent, Ref } from 'react'
import type { IconName } from './iconPaths'
import { Icon, Spinner } from './Icon'

type Common = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'className' | 'type'> & { busy?: boolean; ref?: Ref<HTMLButtonElement> }

// A busy button cannot be pressed again. It is not disabled, as that would take the focus from it
const whileBusy = ({ busy, onClick }: Common) => ({
  'aria-disabled': busy || undefined,
  onClick: busy ? (e: MouseEvent) => e.preventDefault() : onClick,
})

type Props = Common & {
  kind?: 'filled' | 'tonal' | 'outlined' | 'text'
  danger?: boolean
  icon?: IconName
  busyLabel?: string // what it says while it is busy. Laid out all the time, so that the button keeps its width
  submit?: boolean
}

export function Button({ kind = 'filled', danger, icon, busy, busyLabel, submit, children, ...more }: Props) {
  return (
    <button
      {...more}
      {...whileBusy({ busy, onClick: more.onClick })}
      type={submit ? 'submit' : 'button'}
      className={`button ${kind}${danger ? ' danger' : ''}${icon ? ' with-icon' : ''}`}
    >
      <span className="button-label" data-hidden={!!(busy && busyLabel)}>
        {icon && <Icon name={icon} size={18} />}
        {children}
      </span>
      {busyLabel && (
        <span className="button-label" data-hidden={!busy}>
          <Spinner />
          {busyLabel}
        </span>
      )}
    </button>
  )
}

// The label is what a screen reader says, and the tooltip; while it is busy the spinner takes the icon's place
export function IconButton({ icon, label, busy, ...more }: Common & { icon: IconName; label: string }) {
  return (
    <button {...more} {...whileBusy({ busy, onClick: more.onClick })} type="button" className="icon-button" aria-label={label} title={label}>
      {busy ? <Spinner size={24} /> : <Icon name={icon} />}
    </button>
  )
}
