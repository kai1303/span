import { sessionAction } from './SessionAction'
import { useMemo, useState } from 'react'
import {
  Button,
  Switcher,
  SankeyChart,
  matchesTraffic,
  trafficRibbons,
  type TrafficPins,
} from '../../design-system'
import { MetricPanel } from './MetricPanel'
import type { ChartProps } from './FactoryOperations'
import { compact, duration } from './metrics'
import {
  routeSummary,
  modelTraffic,
  trafficMeasures,
  trafficOrder,
  type TrafficMeasure,
} from './modelTraffic'

const colors = {
  Passed: '#6bd7b5',
  Recovered: '#f0bc75',
  Failed: '#fa9196',
  Cancelled: '#abb0bc',
  Open: '#88bdff',
}

// Aggregated work can exceed a day. Keep minutes visible when comparing routes.
function workTime(ms: number) {
  if (ms < 86400000) return duration(ms)
  const minutes = Math.round(ms / 60000)
  return Math.floor(minutes / 60) + 'h ' + (minutes % 60) + 'm'
}

export function ModelTrafficFlow({
  rows,
  days,
  select,
  role,
}: ChartProps & { days: number; role?: import('./model').AgentRole }) {
  const [measure, setMeasure] = useState<TrafficMeasure>('Calls')
  const [pins, pin] = useState<TrafficPins>({})
  const { routes, missing, mixed, unlinked } = useMemo(
    () => modelTraffic(rows, measure, role),
    [rows, measure, role],
  )
  const layout = useMemo(() => trafficRibbons(routes, trafficOrder, colors), [routes])
  const total = routes.reduce((sum, r) => sum + r.weight, 0)
  const active = routes.filter((r) => matchesTraffic(r, pins))
  const sessions = [...new Set(active.map((r) => r.row))]
  const weight = active.reduce((sum, r) => sum + r.weight, 0)
  const format = (value: number) =>
    measure === 'Time'
      ? workTime(value)
      : measure === 'Tokens'
        ? compact(value)
        : value.toLocaleString('en-US')
  const path = Object.values(pins).join(' → ')
  const unit =
    measure === 'Time' ? 'work time' : measure === 'Tokens' ? 'tokens' : weight === 1 ? 'call' : 'calls'
  return (
    <MetricPanel
      onKeyDown={(e) => {
        if (e.key === 'Escape') pin({})
      }}
      heading={
        <div className="line sf-wrap">
          <h2>Model traffic flow</h2>
          <Switcher
            label="Traffic measure"
            value={measure}
            options={trafficMeasures}
            onChange={setMeasure}
            fit
          />
        </div>
      }
    >
      <div className="line sf-wrap" style={{ minHeight: 28 }}>
        <div className="line sf-wrap" role="status">
          <strong>
            {active.length ? format(weight) : '—'} {unit}
          </strong>
          <small>
            {sessions.length} {sessions.length === 1 ? 'session' : 'sessions'} · {days} days
          </small>
        </div>
        {path && (
          <div className="line sf-wrap">
            <small>{path}</small>
            <Button variant="quiet" onClick={() => pin({})}>
              Clear route
            </Button>
            {sessionAction(select, path + ' · ' + measure, sessions)}
          </div>
        )}
      </div>
      {routes.length ? (
        <SankeyChart
          dotted
          label={'Model routing by ' + measure}
          headings={['Stage', 'Model', 'Reasoning', 'Session outcome']}
          layout={layout}
          describe={(ids) => {
            const preview = ids.map((id) => routes[Number(id)])
            const amount = preview.reduce((sum, r) => sum + r.weight, 0)
            const unitName = measure === 'Calls' ? (amount === 1 ? 'call' : 'calls') : unit
            return (
              format(amount) +
              ' ' +
              unitName +
              ' · ' +
              Math.round((1000 * amount) / total) / 10 +
              '% of total · ' +
              routeSummary(preview, measure !== 'Tokens')
            )
          }}
          traffic={{ routes, pins, format, onChange: pin }}
        />
      ) : (
        <small>No measured {unit} to plot for this period.</small>
      )}
      {path && !active.length && !!routes.length && <small>No measured {unit} for this route.</small>}
      <small>
        {measure === 'Time'
          ? 'Each model visit counts once. Parallel work adds up.'
          : measure === 'Tokens'
            ? 'Only complete token counts are included.'
            : 'Each recorded model call counts once.'}{' '}
        Recovered sessions passed Review after a retry or failed check.
        {missing > 0 && ' Partial data · ' + missing + ' missing measurements.'}
        {mixed > 0 && ' Excluded ' + workTime(mixed) + ' across mixed routes.'}
        {unlinked > 0 && ' ' + unlinked + ' calls without a linked visit.'}
      </small>
    </MetricPanel>
  )
}
