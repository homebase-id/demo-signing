import { iconPaths, type IconName } from './iconPaths'

// Decoration: what it stands for is said in words beside it, or by the button around it
export const Icon = ({ name, size = 24, className }: { name: IconName; size?: number; className?: string }) => (
  <svg className={className ? `icon ${className}` : 'icon'} width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
    <path d={iconPaths[name]} />
  </svg>
)

export const Spinner = ({ size = 18 }: { size?: number }) => <span className="spinner" style={{ width: size, height: size }} aria-hidden="true" />
