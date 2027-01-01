import { useRef } from 'react'
import { motion, useInView } from 'motion/react'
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
  revealOnView?: boolean
}

export function ProgressBar({
  label,
  value,
  className,
  color,
  valueText,
  role = 'progressbar',
  steps,
  revealOnView = false,
}: ProgressBarProps) {
  const { reduced, transition } = useControlMotion()
  const ref = useRef<HTMLSpanElement>(null)
  const visible = useInView(ref, { once: true, initial: !revealOnView || reduced })
  const percent = value === null ? undefined : Number.isFinite(value) ? Math.min(100, Math.max(0, value)) : 0
  const count = steps && Number.isInteger(steps) && steps > 1 && steps <= 100 ? steps : 1
  return (
    <span
      ref={ref}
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
          animate={{ scaleX: visible || reduced ? (percent ?? 0) / 100 : 0 }}
          transition={revealOnView && !reduced ? { duration: 0.38, ease: 'easeOut' } : transition}
        />
      )}
    </span>
  )
}
