import { sessionAction } from './SessionAction'
import { useState } from 'react'
import { AreaChart, Button } from '../../design-system'
import type { Cut } from '../../design-system/IllosDayPlot'
import { parseDay } from '../../design-system/dates'
import { duration, type SessionMetric } from './metrics'
import type { usageTrends } from './dailyMetrics'

type Trend = ReturnType<typeof usageTrends>[number]
export type PlotControls = {
  cut: Cut
  pick: (range: Cut) => void
  hover: number | null
  point: (day: number | null) => void
  select: (label: string, rows: SessionMetric[]) => void
}
const date = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' })
const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format
const captions = {
  'Token consumption': 'tokens',
  'Rework time': 'Rework · total',
  'Cycle time': 'Cycle · average per PR',
}
const short = { 'Token consumption': 'Tokens', 'Rework time': 'Rework', 'Cycle time': 'Cycle' }

export function OverviewPlot({
  trends,
  cut,
  pick,
  hover,
  point,
  select,
}: PlotControls & { trends: Trend[] }) {
  const [compare, toggle] = useState(false)
  const [solo, isolate] = useState<number | null>(null)
  const tokens = trends[0].measure === 'Token consumption'
  const labels = trends[0].current.dates.map((key) => date.format(parseDay(key)))
  const end = labels.length - 1
  const first = cut ? Math.min(...cut) : (hover ?? 0)
  const last = cut ? Math.max(...cut) : (hover ?? end)
  const range = first === last ? labels[first] : labels[first] + ' – ' + labels[last]
  const inspected = cut != null || hover != null
  const format = (n: number | null, exact = false) =>
    n == null ? '—' : tokens ? (exact ? n.toLocaleString('en-US') : compact(n)) : duration(n)
  const parts = trends.map(({ measure, current, prior }, index) => {
    const overall = current.range(0, end)
    const selected = inspected ? current.range(first, last) : overall
    const previous = compare && prior.measured ? prior.range(first, last) : null
    const detail =
      (selected.value == null
        ? selected.partial
          ? 'Unavailable'
          : measure === 'Cycle time'
            ? 'No PRs'
            : 'No measurement'
        : format(selected.value, true)) + (selected.partial ? ' (partial)' : '')
    const comparison = previous
      ? ' vs ' + format(previous.value, true) + (previous.partial ? ' (partial)' : '')
      : ''
    return {
      measure,
      index,
      overall,
      selected,
      description: short[measure] + ' ' + detail + comparison,
      values: current.values,
      before: compare && prior.measured ? prior.values : null,
    }
  })
  const visible = parts.filter((p) => solo == null || p.index === solo)
  const [main, other] = visible
  const peak = Math.max(...visible.flatMap((p) => [...p.values, ...(p.before ?? [])].map((v) => v ?? 0)))
  const divisor = tokens ? 1 : peak >= 60000 ? 60000 : 1000
  const scale = (n: number | null) => (n == null ? null : n / divisor)
  const plot = (p: typeof main) => ({ values: p.values.map(scale), before: p.before?.map(scale) })
  const readout = range + ' · ' + visible.map((p) => p.description).join(' · ')
  const available = visible.some(
    (p) => trends[p.index].current.measured || p.overall.value != null || p.before,
  )
  return (
    <div className="fm-overview-plot" data-cycle={main.measure === 'Cycle time'}>
      <div className="line sf-wrap fm-time-key">
        {parts.map(({ measure, overall, index }) => {
          const metric = (
            <>
              <strong>{format(overall.value)}</strong>
              <span>
                {captions[measure]}
                {overall.partial ? ' · Partial' : ''}
              </span>
            </>
          )
          return tokens ? (
            <div key={measure}>{metric}</div>
          ) : (
            <Button
              key={measure}
              variant="quiet"
              data-active={solo == null || solo === index}
              aria-pressed={solo === index}
              onClick={() => isolate(solo === index ? null : index)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') isolate(null)
              }}
            >
              <i aria-hidden="true" />
              {metric}
            </Button>
          )
        })}
        {visible.some((p) => trends[p.index].prior.measured) && (
          <Button
            variant="quiet"
            className="fm-prior"
            aria-pressed={compare}
            onClick={() => toggle(!compare)}
          >
            <i aria-hidden="true" /> Prior {labels.length} days
          </Button>
        )}
      </div>
      <small className="fm-plot-readout">{inspected || compare ? readout : range}</small>
      {available ? (
        <AreaChart
          key={main.measure + labels.length}
          controlled
          exactDays
          pinDay
          {...plot(main)}
          companion={other ? plot(other) : undefined}
          label={tokens ? 'Daily tokens' : 'Time efficiency'}
          says={readout}
          here={hover}
          onHere={point}
          cut={cut}
          onCut={pick}
          name={(i) => labels[i]}
          mark={(n) => compact(n) + (tokens ? '' : divisor === 60000 ? 'm' : 's')}
        />
      ) : (
        <small className="fm-usage-empty">No measurements for this period.</small>
      )}
      <div className="line sf-wrap fm-plot-footer">
        {cut ? (
          <>
            {sessionAction(select, visible.map((p) => short[p.measure]).join(' + ') + ' · ' + range, [
              ...new Set(visible.flatMap((p) => p.selected.sessions)),
            ])}
            <Button
              variant="quiet"
              onClick={() => {
                pick(null)
                point(null)
              }}
            >
              Clear range
            </Button>
          </>
        ) : (
          <small>
            {tokens ? 'By visit date.' : 'Rework by visit date. Cycle time by PR date.'} Select a day or drag
            across dates to see sessions.
          </small>
        )}
      </div>
    </div>
  )
}
