import { MotionButton } from './primitives'
import { type ReactNode, useRef, useLayoutEffect } from 'react'
import { motion, useIsPresent } from 'motion/react'
import { X } from 'lucide-react'
import { useControlMotion } from './motion'
import './review.css'

type Props = {
  title: string
  children: ReactNode
  onClose: () => void
  moveFocus?: boolean
  locked?: boolean
}
export function DetailsPane({ title, children, onClose, moveFocus, locked }: Props) {
  const { interactive, reveal, reduced } = useControlMotion()
  const present = useIsPresent()
  const heading = useRef<HTMLHeadingElement>(null)
  useLayoutEffect(() => {
    if (moveFocus) {
      heading.current?.focus({ preventScroll: true })
      heading.current?.closest('aside')?.scrollIntoView({ block: 'nearest' })
    }
  }, [moveFocus])
  return (
    <motion.aside
      aria-label={title + ' details'}
      className="rv-details"
      inert={!present}
      {...reveal}
      initial={reduced ? false : { opacity: 0, x: 8, y: 0 }}
      animate={{ opacity: 1, x: 0, y: 0 }}
      exit={{ opacity: 0, x: reduced ? 0 : 6 }}
    >
      <div className="line rv-title">
        <h2 tabIndex={-1} ref={heading}>
          {title}
        </h2>
        <MotionButton
          type="button"
          variant="quiet"
          className="end"
          aria-label="Close details"
          disabled={locked}
          onClick={onClose}
          {...interactive}
        >
          <X />
        </MotionButton>
      </div>
      {children}
    </motion.aside>
  )
}
