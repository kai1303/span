import { useMemo, useState } from 'react'
import { AttemptPlot, BucketGrid, Switcher } from '../../design-system'
import { MetricPanel } from './MetricPanel'
import { sessionAction } from './SessionAction'
import { stages, type AgentRole } from './model'
import { duration, roles } from './metrics'
import { bands, latency, latencySummary } from './operationalMetrics'
import type { PeriodProps } from './FactoryOperations'

const modes = ['Heatmap', 'Attempts'] as const
const stamp = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
})
const day = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' })

export function StageDurations({ rows, days, now, select, role }: PeriodProps & { role: AgentRole | 'all' }) {
  const [mode, switchMode] = useState<(typeof modes)[number]>('Heatmap')
  const { columns, missing, width } = useMemo(() => latency(rows, now, days, role), [rows, now, days, role])
  const samples = useMemo(
    () => columns.flatMap((c) => c.samples).sort((a, b) => a.started - b.started),
    [columns],
  )
  const points = useMemo(
    () =>
      samples.map((s) => ({
        time: s.started,
        value: s.ms,
        detail:
          stamp.format(s.started) +
          ' · ' +
          stages[roles.indexOf(s.role)].name +
          ' · Attempt ' +
          (s.attempt + 1) +
          ' · ' +
          duration(s.ms) +
          ' · ' +
          s.row.label,
      })),
    [samples],
  )
  const [windowStart, resetWindow] = useState(role + columns[0].start)
  const [pinned, pin] = useState<number | null>(null)
  const [preview, inspect] = useState<number | null>(null)
  if (windowStart !== role + columns[0].start) {
    resetWindow(role + columns[0].start)
    pin(null)
    inspect(null)
  }
  const heatmap = mode === 'Heatmap'
  const period = heatmap && pinned != null ? columns[pinned] : null
  const attempt = !heatmap && pinned != null ? samples[pinned] : null
  const active = heatmap && preview != null ? columns[preview] : period
  const summary = useMemo(() => latencySummary(active?.samples ?? samples), [active, samples])
  const range = (p: (typeof columns)[number]) => p.label + (width > 1 ? ' – ' + day.format(p.end - 1) : '')
  function clear() {
    pin(null)
    inspect(null)
  }
  return (
    <MetricPanel
      className="fm-duration"
      onKeyDown={(e) => {
        if (e.key === 'Escape') clear()
      }}
      heading={
        <div className="line sf-wrap">
          <h2>Stage duration</h2>
          <Switcher
            fit
            label="Duration view"
            options={modes}
            value={mode}
            onChange={(v) => {
              switchMode(v)
              clear()
            }}
          />
        </div>
      }
    >
      {period &&
        sessionAction(
          select,
          'Stage duration · ' + range(period),
          latencySummary(period.samples).rows,
          role === 'all' ? undefined : { role },
        )}
      {attempt && sessionAction(select, points[pinned!].detail, [attempt.row], { role: attempt.role })}
      {samples.length ? (
        <>
          <div className="line sf-wrap fm-duration-stats" role="status">
            <strong>
              {duration(summary.p95)} <small>p95</small>
            </strong>
            <span>Median {duration(summary.p50)}</span>
            <span>{summary.total} attempts</span>
            <span>{summary.slow} at 10m or more</span>
            {active && <small>{range(active)}</small>}
          </div>
          {heatmap ? (
            <BucketGrid
              key={role + days}
              label="Attempt durations"
              bands={bands}
              columns={columns}
              selected={pinned}
              onSelect={pin}
              onInspect={inspect}
            />
          ) : (
            <AttemptPlot
              key={role + days}
              label="Individual attempt durations"
              points={points}
              start={columns[0].start}
              end={now}
              threshold={summary.p95!}
              format={duration}
              selected={pinned}
              onSelect={pin}
            />
          )}
        </>
      ) : (
        <small>No measured attempts.</small>
      )}
      <small>
        By attempt start ·{' '}
        {heatmap ? (width === 1 ? 'Daily' : width + '-day intervals') : 'Amber dots exceed p95'}
        {missing ? ' · ' + missing + ' missing timings' : ''}
      </small>
    </MetricPanel>
  )
}
