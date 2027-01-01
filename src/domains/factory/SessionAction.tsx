import { createContext, useContext, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { motion } from 'motion/react'
import { ArrowUpRight } from 'lucide-react'
import { Tooltip, useControlMotion } from '../../design-system'
import type { Focus } from './metricAnalysis'
import type { SessionMetric } from './metrics'

type Open = (label: string, rows: SessionMetric[], focus?: Focus) => void
const HeaderSlot = createContext<HTMLDivElement | null | undefined>(undefined)

// Keep each pin in its chart. A portal lets Escape reach the chart's own key handler.
export function SessionHeader({ heading, children }: { heading: ReactNode; children: ReactNode }) {
  const [slot, setSlot] = useState<HTMLDivElement | null>(null)
  return (
    <HeaderSlot.Provider value={slot}>
      <div className="fm-chart-head">
        {typeof heading === 'string' ? <h2>{heading}</h2> : heading}
        <div className="fm-action-slot" ref={setSlot} />
      </div>
      {children}
    </HeaderSlot.Provider>
  )
}

export function sessionAction(open: Open, label: string, rows: SessionMetric[], focus?: Focus) {
  return (
    <SessionAction key={label} label={label} count={rows.length} onOpen={() => open(label, rows, focus)} />
  )
}

function SessionAction({ label, count, onOpen }: { label: string; count: number; onOpen: () => void }) {
  const slot = useContext(HeaderSlot)
  const { reveal, transition } = useControlMotion()
  if (slot === null) return null
  const name = count
    ? 'View ' + count.toLocaleString('en-US') + (count === 1 ? ' session' : ' sessions')
    : 'No matching sessions'
  const action = (
    <motion.div className="fm-selection" {...reveal} transition={transition}>
      {count ? (
        <Tooltip
          variant="quiet"
          aria-label={name}
          aria-description={label}
          hint={label + ' · ' + name}
          onClick={onOpen}
        >
          <span>View sessions</span>
          <ArrowUpRight aria-hidden size={14} />
        </Tooltip>
      ) : (
        <small>{name}</small>
      )}
    </motion.div>
  )
  return slot ? createPortal(action, slot) : action
}
