import { useMemo, useState } from 'react'
import { ChevronDown, ChevronRight, CircleHelp } from 'lucide-react'
import { Button, Collapse, Panel, Popover, StackedBarChart } from '../../design-system'
import { shortDay } from './activitySeries'
import { datedTrend } from './completionTrend'
import { Drilldown, useDrilldown } from './Drilldown'
import { deadlineEvidence } from './predictability'
import type { OverviewProps } from './Scorecard'
import './predictability.css'

type Window = 'current' | 'previous' | 'upcoming'

export function PredictabilityPanel({ view, data }: OverviewProps) {
  const [mode, show] = useState<Window>()
  const { upcoming, recent } = data.forecast
  const period = mode && data.forecast[mode]
  const { selection, select, close } = useDrilldown(mode)
  const bars = useMemo(
    () => (period ? datedTrend(period.range, period.groups, (r) => r.target, period.range.days < 365) : []),
    [period],
  )
  const [key, index] = selection.split(':')
  const bucket = bars[Number(index)]
  const group = period?.groups.find((g) => g.key === key)
  const bucketRows = new Set(bucket?.rows)
  const rows =
    key === 'recent'
      ? recent
      : bucket && group
        ? group.current.filter((r) => bucketRows.has(r))
        : (group?.current ?? [])
  const title =
    key === 'recent'
      ? 'Completed in the last 7 days'
      : group && [group.label, bucket?.label].filter(Boolean).join(' · ')
  function summary(id: Window, label: string) {
    const window = data.forecast[id]
    if (!window) return null
    const active = mode === id
    const value =
      'rate' in window ? (window.rate == null ? '—' : window.rate + '%') : window.rows.length + ' due'
    const context =
      'hit' in window
        ? window.total
          ? window.hit + ' of ' + window.total
          : window.rows.length
            ? 'No results yet'
            : 'No deadlines'
        : window.flagged.length + ' at risk'
    return (
      <Button className="dp-summary" aria-expanded={active} onClick={() => show(active ? undefined : id)}>
        <small>{label}</small>
        <strong>{value}</strong>
        <small data-risk={'flagged' in window && !!window.flagged.length}>{context}</small>
        {active ? <ChevronDown /> : <ChevronRight />}
      </Button>
    )
  }
  return (
    <Panel className="pane ins-panel dp-panel" aria-label="Delivery predictability">
      <div className="dp-header">
        <div className="line">
          <h2>Delivery predictability</h2>
          <Popover className="quiet" label="How predictability works" trigger={<CircleHelp />}>
            {() => (
              <div className="ia-help">
                <h2>Delivery predictability</h2>
                <p>
                  Tasks, decisions and commitments count once by their latest due date. Late finishes and
                  overdue open items count as misses.
                </p>
                <p>
                  Open items due today and completions with unknown dates stay out of the rate. Both periods
                  use current records, including any rescheduling.
                </p>
                {upcoming && (
                  <p>
                    The next 7 days include today. Blocked items are at risk. So are items still in Backlog or
                    Planned that are due today or tomorrow. Recent completions show pace. Item sizes may vary.
                  </p>
                )}
              </div>
            )}
          </Popover>
        </div>
        <div className="dp-windows">
          {summary('current', 'Deadlines met')}
          {summary('previous', 'Previous')}
          {summary('upcoming', 'Next 7 days')}
        </div>
      </div>
      <Collapse open={!!period} resize>
        {period && (
          <div className="dp-detail">
            <div className="line dp-controls">
              <small>
                {shortDay(period.range.from)} – {shortDay(period.range.to)}
              </small>
              {period.groups.map((g) => (
                <Button
                  key={g.key}
                  variant="quiet"
                  aria-pressed={g.key === selection}
                  onClick={() => (g.key === selection ? close() : select(g.key))}
                >
                  {g.label} <strong>{g.current.length}</strong>
                </Button>
              ))}
              {mode === 'upcoming' && (
                <Button
                  variant="quiet"
                  className="end"
                  aria-pressed={selection === 'recent'}
                  onClick={() => (selection === 'recent' ? close() : select('recent'))}
                >
                  {recent.length} completed last 7 days
                </Button>
              )}
            </div>
            {period.rows.length ? (
              <StackedBarChart
                key={mode}
                label="Work by due date"
                data={bars}
                series={period.groups}
                integers
                height={192}
                onSelect={(i, k) => select(k + ':' + i)}
              />
            ) : (
              <small>No work due in this window.</small>
            )}
            <Drilldown
              inline
              view={view}
              rows={rows}
              title={title}
              close={close}
              completionDetails
              describe={key === 'recent' ? undefined : (r) => deadlineEvidence(r, view.today)}
            />
          </div>
        )}
      </Collapse>
    </Panel>
  )
}
