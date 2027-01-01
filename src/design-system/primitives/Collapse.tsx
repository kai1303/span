import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { AnimatePresence, motion, useIsPresent } from 'motion/react'
import { useControlMotion } from '../motion'

type Props = {
  open: boolean
  children: ReactNode
  id?: string
  className?: string
  resize?: boolean
  animateOnMount?: boolean
  duration?: number
  preserve?: boolean
}

function Body({ id, className, children, resize, duration, open, preserve }: Props) {
  const present = useIsPresent() && open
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
      aria-hidden={present ? undefined : true}
      inert={!present}
      initial={reduced ? false : { height: 0, opacity: 0 }}
      animate={open ? { height: reduced ? 'auto' : height, opacity: 1 } : { height: 0, opacity: 0 }}
      exit={{ height: 0, opacity: 0 }}
      transition={{
        ...transition,
        ...(preserve ? { ease: [0.2, 0, 0, 1] as const } : {}),
        duration: reduced ? 0 : (duration ?? transition.duration),
      }}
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
  // Once opened, nested disclosures can retain their choices while hidden and inert.
  const [visited, visit] = useState(false)
  useLayoutEffect(() => {
    if (props.preserve && open) visit(true)
  }, [open, props.preserve])
  if (props.preserve) return open || visited ? <Body open={open} {...props} /> : null
  const body = open ? <Body open {...props} /> : null
  return reduced ? body : <AnimatePresence initial={!!props.animateOnMount}>{body}</AnimatePresence>
}
