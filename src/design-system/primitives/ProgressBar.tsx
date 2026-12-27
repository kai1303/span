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
}

export function ProgressBar({
  label,
  value,
  className,
  color,
  valueText,
  role = 'progressbar',
}: ProgressBarProps) {
  const { reduced, transition } = useControlMotion()
  const percent = value === null ? undefined : Number.isFinite(value) ? Math.min(100, Math.max(0, value)) : 0
  return (
    <span
      className={className ? 'ds-progress ' + className : 'ds-progress'}
      role={role}
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
      aria-valuetext={valueText}
    >
      <motion.i
        aria-hidden
        style={{ backgroundColor: color }}
        initial={reduced ? false : { scaleX: 0 }}
        animate={{ scaleX: (percent ?? 0) / 100 }}
        transition={transition}
      />
    </span>
  )
}
