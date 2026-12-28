import { type ReactNode } from 'react'
import { motion } from 'motion/react'
import { MotionButton } from './actions'
import { Tooltip } from './Tooltip'
import { useSelectionMotion } from '../motion'
import './switcher.css'

type Props<T extends string | number> = {
  label: string
  options: readonly T[]
  value: T | undefined
  optionLabel?: (value: T) => string
  optionAriaLabel?: (value: T) => string
  count?: (value: T) => number | undefined
  onReselect?: (value: T) => void
  onChange: (value: T) => void
  icon?: (value: T) => ReactNode
  /** Show only the icon and reveal its label on hover or keyboard focus. */
  compact?: boolean
  /** Size segments to their labels and wrap long groups. */
  fit?: boolean
  /** Stack section cards vertically, with the icon above the label. */
  cards?: boolean
  disabled?: boolean
  className?: string
  panelId?: string
}
export function Switcher<T extends string | number>({
  label,
  options,
  value,
  onChange,
  onReselect,
  optionLabel,
  optionAriaLabel,
  count,
  fit,
  cards = false,
  icon,
  compact = false,
  disabled,
  className = '',
  panelId,
}: Props<T>) {
  const highlight = useSelectionMotion()
  const iconCards = cards && compact && !!icon
  const Segment = iconCards ? Tooltip : MotionButton
  const activeIndex = value === undefined ? -1 : options.indexOf(value)
  return (
    <div
      className={'ds-switcher ' + className}
      role="tablist"
      aria-label={label}
      aria-orientation={cards ? 'vertical' : undefined}
      data-compact={(compact && !!icon) || undefined}
      data-fit={(!cards && fit) || undefined}
    >
      {options.map((option, i) => {
        const selected = i === activeIndex
        const text = optionLabel?.(option) ?? String(option)
        const total = count?.(option)
        return (
          <Segment
            key={option}
            {...(iconCards && { hint: text, sideHint: true })}
            className="ds-segment"
            role="tab"
            aria-label={optionAriaLabel?.(option) ?? (total == null ? text : `${text} ${total}`)}
            aria-selected={selected}
            aria-controls={panelId}
            tabIndex={i === Math.max(0, activeIndex) ? 0 : -1}
            disabled={disabled}
            whileTap={disabled ? undefined : { opacity: 0.75 }}
            transition={highlight.transition}
            onClick={() => {
              if (selected) onReselect?.(option)
              else onChange(option)
            }}
            onKeyDown={(e) => {
              const n = options.length
              const keys: Record<string, number> = {
                Home: 0,
                End: n - 1,
                [cards ? 'ArrowUp' : 'ArrowLeft']: (i + n - 1) % n,
                [cards ? 'ArrowDown' : 'ArrowRight']: (i + 1) % n,
              }
              const j = keys[e.key]
              if (typeof j !== 'number' || e.altKey || e.metaKey || e.ctrlKey) return
              e.preventDefault()
              e.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[j]?.focus()
              if (j !== i) onChange(options[j])
            }}
          >
            {selected && <motion.span {...highlight} />}
            {icon?.(option)}
            {!iconCards && <span className="ds-segment-label">{text}</span>}
            {!iconCards && total != null && <small>{total}</small>}
          </Segment>
        )
      })}
    </div>
  )
}
