import { MotionButton } from './primitives'
import { ArrowLeft, ArrowRight, ChevronRight } from 'lucide-react'
import { motion } from 'motion/react'
import { useControlMotion } from './motion'
import './review.css'

type Props = {
  direction: 'upstream' | 'downstream'
  title: string
  onOpen: () => void
  disabled?: boolean
}

export function DependencyRow({ direction, title, onOpen, disabled }: Props) {
  const { interactive, reduced, reveal } = useControlMotion()
  const upstream = direction === 'upstream'
  const Icon = upstream ? ArrowLeft : ArrowRight
  return (
    <MotionButton
      type="button"
      className="rv-link"
      disabled={disabled}
      onClick={onOpen}
      {...reveal}
      {...interactive}
      whileHover="engaged"
      whileFocus="engaged"
      variants={{ engaged: interactive.whileFocus }}
    >
      <small>
        <Icon aria-hidden />
        {upstream ? 'Blocked by' : 'Blocks'}
      </small>
      <span className="clip" title={title}>
        {title}
      </span>
      <motion.span variants={{ engaged: { x: reduced ? 0 : 2 } }}>
        <ChevronRight aria-hidden />
      </motion.span>
    </MotionButton>
  )
}
