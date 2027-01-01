// Adapted from the Illos free Area chart. See Illos-LICENSE.txt.
import { useState } from 'react'
import { motion } from 'motion/react'
import { useChartReveal } from './ChartMotion'
import { Button } from './primitives'
import { DayChart, type Cut, type DayChartProps } from './IllosDayPlot'
import { roof } from './illosShape'
import { blank, number } from './home/chartTheme'
import './illos-charts.css'

export type AreaDay = { label: string; value: number; previous?: number }
type Props = {
  label: string
  days: AreaDay[]
  unit: string
  onSelect?: (selection: AreaDay[] | null) => void
}
const mark = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 })

// Use the controlled plot when several charts share their range and readouts.
type Controlled = Omit<DayChartProps, 'top'> & { controlled: true }
export function AreaChart(props: Props | Controlled) {
  if (!('controlled' in props)) return <StandaloneArea {...props} />
  const { controlled, ...plot } = props
  const peak = Math.max(
    ...[plot.values, plot.before, plot.companion?.values, plot.companion?.before].flatMap(
      (series) => series?.map((value) => value ?? 0) ?? [],
    ),
  )
  return (
    <div className="ds-illos" role="group" aria-label={plot.label}>
      <DayChart {...plot} top={roof(peak)} />
    </div>
  )
}

function StandaloneArea({ label, days, unit, onSelect }: Props) {
  const reveal = useChartReveal()
  const [here, point] = useState<number | null>(null)
  const [picked, setCut] = useState<Cut>(null)
  const [compare, setCompare] = useState(true)
  const valid = (n?: number): n is number => n != null && Number.isFinite(n) && n >= 0
  if (!days.length || !days.every((day) => valid(day.value))) return blank
  const cut = picked && Math.max(...picked) < days.length ? picked : null
  const hover = here != null && here < days.length ? here : null
  const [a, b] = cut
    ? [Math.min(...cut), Math.max(...cut)]
    : hover != null
      ? [hover, hover]
      : [0, days.length - 1]
  const span = days.slice(a, b + 1)
  const total = span.reduce((sum, d) => sum + d.value, 0)
  const baseline = days.every((d) => valid(d.previous))
  const before = baseline && compare ? days.map((d) => d.previous!) : null
  const prior = before?.slice(a, b + 1).reduce((sum, v) => sum + v, 0)
  const delta = prior ? Math.round(((total - prior) * 1000) / prior) / 10 : null
  const range = a === b ? days[a].label : days[a].label + ' – ' + days[b].label
  const summary = number(total) + ' ' + unit + ' · ' + range
  function choose(next: Cut) {
    setCut(next)
    onSelect?.(next ? days.slice(Math.min(...next), Math.max(...next) + 1) : null)
  }
  const values = days.map((d) => d.value)
  return (
    <motion.div className="ds-illos" role="group" aria-label={label} {...reveal}>
      <div className="ds-illos-readout" role="status">
        <div>
          <strong>{number(total)}</strong> {unit}{' '}
          {delta != null && (
            <span>
              {delta > 0 ? '+' : ''}
              {delta}%
            </span>
          )}
        </div>
        <small>
          {range}
          {prior != null && ' · ' + number(prior) + ' in prior period'}
        </small>
      </div>
      <DayChart
        values={values}
        before={before}
        top={roof(Math.max(...values, ...(before ?? [])))}
        mark={mark.format}
        name={(i) => days[i].label}
        cut={cut}
        onCut={choose}
        here={hover}
        onHere={point}
        label={label}
        says={summary}
      />
      <div className="ds-illos-actions">
        {baseline && (
          <Button variant="quiet" aria-pressed={compare} onClick={() => setCompare(!compare)}>
            <i />
            Prior period
          </Button>
        )}
        {cut ? (
          <Button
            variant="quiet"
            onClick={() => {
              point(null)
              choose(null)
            }}
          >
            Clear range
          </Button>
        ) : (
          <small>Drag to select days</small>
        )}
      </div>
    </motion.div>
  )
}
