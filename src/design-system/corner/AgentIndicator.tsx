import { CircleAlert, LoaderCircle } from 'lucide-react'
import { motion } from 'motion/react'
import { useControlMotion } from '../motion'
import { AgentMark } from './AgentMark'
import type { AgentStatus } from './chatStatus'
import './indicator.css'

export function AgentIndicator({ status }: { status?: AgentStatus }) {
  const { reduced, transition } = useControlMotion()
  if (!status) return <AgentMark />
  const { state, count } = status
  return (
    <motion.span
      className="cp-indicator"
      data-state={state}
      aria-hidden
      key={state}
      initial={reduced ? false : { opacity: 0, scale: 0.82 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={transition}
    >
      {count > 1 ? (
        <span className="cp-unread">{count > 9 ? '9+' : count}</span>
      ) : state === 'working' ? (
        <motion.span
          animate={reduced ? { rotate: 0 } : { rotate: 360 }}
          transition={reduced ? transition : { duration: 1.1, ease: 'linear', repeat: Infinity }}
        >
          <LoaderCircle />
        </motion.span>
      ) : state === 'failed' ? (
        <CircleAlert />
      ) : (
        <>
          <AgentMark />
          <span className="cp-unread" />
        </>
      )}
    </motion.span>
  )
}
