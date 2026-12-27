import { motion } from 'motion/react'
import { useControlMotion } from './motion'
import './review.css'

export function HealthIndicator({ label, color }: { label: string; color: string }) {
  const { reveal, transition } = useControlMotion()
  return (
    <span className="rv-health">
      <motion.i aria-hidden animate={{ backgroundColor: color }} transition={transition} />
      <motion.span key={label} {...reveal} style={{ color }}>
        {label}
      </motion.span>
    </span>
  )
}
