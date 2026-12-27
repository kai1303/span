import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { AnimatePresence, motion, useIsPresent } from 'motion/react'
import { useControlMotion } from '../motion'

type Props = {
  open: boolean
  children: ReactNode
  id?: string
  className?: string
  resize?: boolean
  duration?: number
}

function Body({ id, className, children, resize, duration }: Omit<Props, 'open'>) {
  const present = useIsPresent()
  const { reduced, transition } = useControlMotion()
  const content = useRef<HTMLDivElement>(null)
  const [height, measure] = useState<number | 'auto'>('auto')
  // Only observe lists whose contents can change while they are expanded.
  useLayoutEffect(() => {
    if (!resize || reduced || !present) return
    const node = content.current!
    const update = () => {
      if (node.getClientRects().length) measure(node.offsetHeight)
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(node)
    return () => observer.disconnect()
  }, [resize, reduced, present])
  return (
    <motion.div
      id={id}
      className={className}
      inert={!present}
      initial={reduced ? false : { height: 0, opacity: 0 }}
      animate={{ height: reduced ? 'auto' : height, opacity: 1 }}
      exit={{ height: 0, opacity: 0 }}
      transition={{ ...transition, duration: reduced ? 0 : (duration ?? transition.duration) }}
      style={{ overflow: 'clip', overflowClipMargin: '3px', minWidth: 0 }}
    >
      <div ref={content} style={{ display: 'flow-root' }}>
        {children}
      </div>
    </motion.div>
  )
}

export function Collapse({ open, ...props }: Props) {
  const { reduced } = useControlMotion()
  const body = open ? <Body {...props} /> : null
  return reduced ? body : <AnimatePresence initial={false}>{body}</AnimatePresence>
}
