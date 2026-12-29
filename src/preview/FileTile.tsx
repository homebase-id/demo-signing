import { Icon } from '../ui/Icon'
import { kindOf } from './previewKind'

const icons = { pdf: 'pdf', picture: 'image', text: 'text' } as const

export function FileTile({ name, size = 40 }: { name: string; size?: number }) {
  const kind = kindOf(name)
  return (
    <span className={kind === 'picture' ? 'file-tile picture' : 'file-tile'} style={{ width: size, height: size }}>
      <Icon name={kind ? icons[kind] : 'description'} size={size * 0.55} />
    </span>
  )
}
