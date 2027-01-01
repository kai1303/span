import { useId, useState, type ReactNode } from 'react'
import { ChevronRight } from 'lucide-react'
import { motion } from 'motion/react'
import { MotionButton } from './actions'
import { Collapse } from './Collapse'
import { useControlMotion } from '../motion'

export function Disclosure({ label, children }: { label: ReactNode; children: ReactNode }) {
  const [expanded, setExpanded] = useState(false)
  const id = useId()
  const { interactive, transition } = useControlMotion()
  return (
    <div className="ds-disclosure">
      <MotionButton
        {...interactive}
        variant="quiet"
        className="line"
        aria-expanded={expanded}
        aria-controls={id}
        onClick={() => setExpanded(!expanded)}
      >
        <motion.span
          className="line"
          animate={{ rotate: expanded ? 90 : 0 }}
          transition={transition}
          aria-hidden
        >
          <ChevronRight />
        </motion.span>
        {label}
      </MotionButton>
      <div id={id}>
        <Collapse open={expanded} resize>
          {children}
        </Collapse>
      </div>
    </div>
  )
}
