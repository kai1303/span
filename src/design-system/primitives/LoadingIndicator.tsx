import { LoaderCircle } from 'lucide-react'
import { motion } from 'motion/react'
import { useControlMotion } from '../motion'
import './feedback.css'

// Omit the label when the enclosing control already describes the pending action.
export function LoadingIndicator({ label, block = false }: { label?: string; block?: boolean }) {
  const { reduced } = useControlMotion()
  return (
    <span
      className="ds-loading"
      data-block={block || undefined}
      role={label ? 'status' : undefined}
      aria-label={label}
      aria-hidden={!label || undefined}
    >
      <motion.span
        initial={{ rotate: 0 }}
        animate={reduced ? { rotate: 0 } : { rotate: 360 }}
        transition={reduced ? { duration: 0 } : { duration: 0.85, ease: 'linear', repeat: Infinity }}
      >
        <LoaderCircle aria-hidden />
      </motion.span>
    </span>
  )
}
