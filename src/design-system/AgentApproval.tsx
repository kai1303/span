// Gate artwork and states adapted from Illos AgentApproval. See Illos-LICENSE.txt.
import { useId, useLayoutEffect, useMemo, useRef, type ReactNode } from 'react'
import { motion } from 'motion/react'
import { useControlMotion } from './motion'
import gate from './agent-gate.svg?raw'
import './agent-approval.css'

type Props = {
  state?: 'wait' | 'open' | 'shut'
  facts?: [string, ReactNode][]
  children?: ReactNode
  compact?: boolean
  paused?: boolean
}

export function AgentApproval({ state = 'wait', facts, children, compact, paused }: Props) {
  const id = useId()
  const drawing = useRef<HTMLDivElement>(null)
  const { reduced, update } = useControlMotion()
  // Only the bundled SVG goes into the markup. Keep clip paths local to each gate.
  const markup = useMemo(() => ({ __html: gate.replaceAll('li-agent-gate-', id + '-') }), [id])
  useLayoutEffect(() => {
    const svg = drawing.current!.querySelector('svg')!
    const arrive = state === 'wait' && !svg.hasAttribute('data-illos-gate') && !reduced && !paused
    svg.setAttribute('data-illos-gate', arrive ? 'next' : state)
    if (!arrive) return
    const timer = window.setTimeout(() => svg.setAttribute('data-illos-gate', 'wait'), 60)
    return () => window.clearTimeout(timer)
  }, [state, reduced, paused])
  return (
    <motion.div className="ds-agent-approval" data-compact={compact} {...update}>
      <div className="ds-gate-art" ref={drawing} aria-hidden="true" dangerouslySetInnerHTML={markup} />
      {facts && (
        <dl>
          {facts.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      )}
      {children && <div className="ds-gate-actions">{children}</div>}
    </motion.div>
  )
}
