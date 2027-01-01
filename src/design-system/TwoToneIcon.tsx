import type { Icon } from '@phosphor-icons/react'

export type TwoToneGlyph = { icon: Icon; accent: string }

// The accent shares Phosphor's 256-unit grid so both layers scale together.
export function TwoToneIcon({
  icon: Icon,
  accent,
  size = 18,
  label,
  className,
  ...attributes
}: TwoToneGlyph & {
  size?: number | 'auto'
  label?: string
  className?: string
  'data-kind'?: string
  'data-warning'?: boolean
}) {
  return (
    <svg
      aria-hidden={label ? undefined : true}
      aria-label={label}
      role={label ? 'img' : undefined}
      {...attributes}
      className={className ? 'ds-two-tone ' + className : 'ds-two-tone'}
      viewBox="0 0 256 256"
      style={size === 'auto' ? undefined : { width: size, height: size }}
      fill="currentColor"
    >
      <Icon
        weight="fill"
        size={256}
        color="color-mix(in srgb, currentColor 60%, var(--canvas))"
        style={{ width: 256, height: 256, color: 'inherit' }}
      />
      <path d={accent} stroke="currentColor" strokeWidth={4} strokeLinejoin="round" />
    </svg>
  )
}
