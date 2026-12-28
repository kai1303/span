import { motion } from 'motion/react'
import { useControlMotion } from '../motion'
import './progress.css'

type ProgressBarProps = {
  label: string
  value: number | null
  className?: string
  color?: string
  valueText?: string
  role?: 'meter' | 'progressbar'
  steps?: number
}

export function ProgressBar({
  label,
  value,
  className,
  color,
  valueText,
  role = 'progressbar',
  steps,
}: ProgressBarProps) {
  const { reduced, transition } = useControlMotion()
  const percent = value === null ? undefined : Number.isFinite(value) ? Math.min(100, Math.max(0, value)) : 0
  const count = steps && Number.isInteger(steps) && steps > 1 && steps <= 100 ? steps : 1
  return (
    <span
      className={className ? 'ds-progress ' + className : 'ds-progress'}
      role={role}
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
      aria-valuetext={valueText}
      data-stepped={count > 1 || undefined}
    >
      {count > 1 ? (
        Array.from({ length: count }, (_, i) => (
          <i
            key={i}
            aria-hidden
            style={{
              backgroundColor: i < Math.round(((percent ?? 0) * count) / 100) ? color : 'var(--dim)',
            }}
          />
        ))
      ) : (
        <motion.i
          aria-hidden
          style={{ backgroundColor: color }}
          initial={reduced ? false : { scaleX: 0 }}
          animate={{ scaleX: (percent ?? 0) / 100 }}
          transition={transition}
        />
      )}
    </span>
  )
}
