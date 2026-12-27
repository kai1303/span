import type { ReactNode } from 'react'
import { motion } from 'motion/react'
import { useControlMotion } from '../motion'
import './feedback.css'

type Content = { children: ReactNode }

export function Notice({ children, role }: Content & { role?: 'alert' | 'status' }) {
  const { update } = useControlMotion()
  return (
    <motion.div {...update} role={role} className="line ds-notice">
      {children}
    </motion.div>
  )
}

type EmptyProps = Content & {
  variant?: 'panel' | 'inline' | 'compact' | 'card' | 'page'
  className?: string
}

export function EmptyState({ children, variant = 'panel', className }: EmptyProps) {
  const { update } = useControlMotion()
  const surface = variant === 'panel' ? 'pane' : ''
  const classes = ['ds-empty', surface, className].filter(Boolean).join(' ')
  if (variant === 'inline')
    return (
      <motion.small {...update} className={classes} data-empty={variant}>
        {children}
      </motion.small>
    )
  return (
    <motion.div {...update} className={classes} data-empty={variant}>
      {children}
    </motion.div>
  )
}
