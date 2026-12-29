import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { Icon } from './Icon'
import type { IconName } from './iconPaths'

export interface MenuItem {
  label: string
  icon?: IconName
  danger?: boolean
  onSelect: () => void
}

type Props = { label: string; button: ReactNode; head?: ReactNode; items: MenuItem[] }

// A button with a menu under it. The arrow keys go through the items, Escape and a click elsewhere close it
export function Menu({ label, button, head, items }: Props) {
  const [open, setOpen] = useState(false)
  const around = useRef<HTMLDivElement>(null)
  const opener = useRef<HTMLButtonElement>(null)
  const itemsOf = () => Array.from(around.current?.querySelectorAll<HTMLElement>('[role=menuitem]') ?? [])

  useEffect(() => {
    if (!open) return
    itemsOf()[0]?.focus()
    const elsewhere = (e: PointerEvent) => around.current?.contains(e.target as Node) || setOpen(false)
    document.addEventListener('pointerdown', elsewhere)
    return () => document.removeEventListener('pointerdown', elsewhere)
  }, [open])

  const close = () => {
    opener.current?.focus()
    setOpen(false)
  }
  const onKeyDown = (e: KeyboardEvent) => {
    if (!open) return
    const all = itemsOf()
    const at = all.indexOf(document.activeElement as HTMLElement)
    const to = { ArrowDown: at + 1, ArrowUp: at - 1 + all.length, Home: 0, End: all.length - 1 }[e.key]
    if (to !== undefined) all[to % all.length].focus()
    else if (e.key === 'Escape') close()
    else if (e.key === 'Tab') return setOpen(false)
    else return
    e.preventDefault()
  }

  return (
    <div className="menu-around" ref={around} onKeyDown={onKeyDown}>
      <button
        type="button"
        className="icon-button"
        ref={opener}
        aria-label={label}
        title={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {button}
      </button>
      {open && (
        <div className="menu">
          {head && <div className="menu-head">{head}</div>}
          <div role="menu" aria-label={label}>
            {items.map(({ label: name, icon, danger, onSelect }) => (
              <button
                key={name}
                type="button"
                role="menuitem"
                tabIndex={-1}
                className={danger ? 'menu-item danger' : 'menu-item'}
                onClick={() => {
                  close()
                  onSelect()
                }}
              >
                {icon && <Icon name={icon} size={20} />}
                {name}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
