import type { ReactNode } from 'react'
import { IconButton } from './Button'

type Props = { title: ReactNode; under?: ReactNode; back: { label: string; onClick: () => void; disabled?: boolean }; children?: ReactNode }

// The bar of a page that is opened from the list: back, what it is, and what can be done with it
export function TopBar({ title, under, back, children }: Props) {
  return (
    <header className="bar">
      <IconButton icon="arrowBack" label={back.label} onClick={back.onClick} disabled={back.disabled} />
      <div className="bar-title">
        <h1>{title}</h1>
        {under && <p>{under}</p>}
      </div>
      {children}
    </header>
  )
}
