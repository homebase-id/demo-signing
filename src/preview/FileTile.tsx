import { Icon } from '../ui/Icon'
import { previewOf } from './previewKind'

const icons = { pdf: 'pdf', image: 'image', text: 'text' } as const

export function FileTile({ file, size = 40 }: { file: { name: string; type: string }; size?: number }) {
  const kind = previewOf(file)?.kind
  return (
    <span className={kind === 'image' ? 'file-tile picture' : 'file-tile'} style={{ width: size, height: size }}>
      <Icon name={kind ? icons[kind] : 'description'} size={size * 0.55} />
    </span>
  )
}
