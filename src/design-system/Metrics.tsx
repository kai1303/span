import { Panel, Button } from './primitives'
import { motion } from 'motion/react'
import { useControlMotion } from './motion'
import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react'
import { comparison } from './dates'
import './library.css'

export type Metric = {
  id: string
  label: string
  value: number
  previous?: number
  unit?: string
  lowerIsBetter?: boolean
  tone?: 'violet' | 'mint' | 'amber'
}
export type MetricsProps = {
  items: Metric[]
  comparisonLabel?: string
  onSelect?: (id: string) => void
  selected?: string
}
const format = (v: number) => v.toLocaleString('en-US', { maximumFractionDigits: 1 })
export function Metrics({ items, comparisonLabel = 'previous period', onSelect, selected }: MetricsProps) {
  const { update } = useControlMotion()
  if (!items.length) return <div className="ws-free">No metrics available</div>
  return (
    <div className="ws-metrics">
      {items.map((m) => {
        const diff = m.previous === undefined ? undefined : comparison(m.value, m.previous)
        const Icon = diff ? (diff > 0 ? ArrowUpRight : ArrowDownRight) : Minus
        const trend = diff ? (diff > 0 !== !!m.lowerIsBetter ? 'good' : 'bad') : 'flat'
        return (
          <Panel key={m.id} className="ws-metric" data-tone={m.tone} aria-label={m.label}>
            <div className="metric-label">
              {onSelect ? (
                <Button
                  className="metric-link"
                  aria-pressed={selected === m.id}
                  onClick={() => onSelect(m.id)}
                >
                  {m.label}
                </Button>
              ) : (
                m.label
              )}
            </div>
            <div className="ws-row metric-values">
              <motion.strong key={m.value} {...update}>
                {format(m.value)}
                {m.unit && <small>{m.unit}</small>}
              </motion.strong>
              {diff !== undefined && (
                <motion.span
                  key={'trend-' + diff}
                  {...update}
                  data-trend={trend}
                  aria-label={
                    diff === null
                      ? 'No percentage baseline'
                      : diff > 0
                        ? 'Increase'
                        : diff < 0
                          ? 'Decrease'
                          : 'No change'
                  }
                >
                  <Icon />
                  {diff === null ? 'New' : format(Math.abs(diff)) + '%'}
                </motion.span>
              )}
            </div>
            {m.previous !== undefined && (
              <div className="metric-context">
                {format(m.previous)}
                {m.unit} {comparisonLabel}
              </div>
            )}
          </Panel>
        )
      })}
    </div>
  )
}
