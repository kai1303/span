import { useMemo, useState } from 'react'
import { CircleHelp, Pencil } from 'lucide-react'
import { Button, Panel, Popover, ProgressBar, Select, StackedBarChart, Switcher } from '../../design-system'
import { dateKey, moveDay } from '../../design-system/dates'
import { alignmentTrend } from './alignment'
import { shortDay } from './activitySeries'
import { Drilldown, useDrilldown } from './Drilldown'
import type { OverviewProps } from './Scorecard'
import { PriorityView } from './PriorityView'
import type { RecordItem } from '../../workspace'
import './alignment.css'

const percent = (n?: number) => (n == null ? '—' : Number(n.toFixed(1)) + '%')

export function AlignmentPanel({ view, data }: OverviewProps) {
  const [mode, setMode] = useState('Trend')
  const [period, setPeriod] = useState('current')
  const { selection, select, close } = useDrilldown(mode)
  const { alignment, allocation } = data
  const { groups, breakdown, evidence } = alignment
  const { from, to, days, custom } = view
  const bars = useMemo(
    () => alignmentTrend({ from, to, days, custom }, alignment),
    [from, to, days, custom, alignment],
  )
  const [on] = groups
  const delta =
    on.share != null && on.priorShare != null ? Number((on.share - on.priorShare).toFixed(1)) : undefined
  const bucket = bars[Number(period)]
  const prior = period === 'previous'
  const dates = prior ? [moveDay(from, -days), moveDay(from, -1)] : [from, to]
  const periodName = bucket?.label ?? dates.map(shortDay).join(' – ')
  const tasks = bucket?.rows ?? (prior ? allocation.previous : allocation.current)
  const group = groups.find((g) => g.key === selection)
  const project = breakdown.find((p) => 'project:' + p.id === selection)
  const title = project
    ? (project.project?.title ?? 'No available project')
    : group && group.label + ' · ' + periodName
  const rows = project?.rows ?? tasks.filter((r) => evidence.get(r.id)?.key === selection)
  function describe(r: RecordItem) {
    const info = evidence.get(r.id)!
    const label = groups.find((g) => g.key === info.key)!.label
    const day = dateKey(new Date(r.completedAt || r.updated))
    return [label, info.reason, (r.completedAt ? 'Completed ' : 'Last updated ') + day].join(' · ')
  }
  function pick(key: string) {
    if (key === selection) close()
    else select(key)
  }
  return (
    <Panel className="pane ins-panel ra-panel" aria-label="Roadmap alignment">
      <div className="line ins-head">
        <h2>Roadmap alignment</h2>
        <Popover label="How alignment works" className="quiet" trigger={<CircleHelp />}>
          {() => (
            <div className="ia-help">
              <h2>How alignment works</h2>
              <p>
                Each completed task counts once. A task is on roadmap if it links to an objective directly or
                through its project.
              </p>
              <p>
                Use the task label <strong>On roadmap</strong> or <strong>Off roadmap</strong> to override the
                link. Without an override, missing or canceled links stay unmapped. Conflicting labels also
                stay unmapped.
              </p>
              {mode === 'Priorities' ? (
                <p>
                  Both periods use the current task priority, links and labels. Select a band to see the
                  completed tasks.
                </p>
              ) : (
                <p>
                  Edit a project’s objective under More project properties. Both periods use today’s links and
                  labels. The change is in percentage points (pp). Empty columns mean no completions.
                </p>
              )}
            </div>
          )}
        </Popover>
        <Switcher
          fit
          className="end"
          label="Alignment view"
          options={['Trend', 'Projects', 'Priorities']}
          value={mode}
          onChange={(next) => {
            setMode(next)
            setPeriod('current')
          }}
        />
      </div>
      {mode === 'Priorities' ? (
        <PriorityView view={view} data={data} describe={describe} />
      ) : (
        <>
          <div className="line ra-summary">
            <strong>{percent(on.share)}</strong>
            <span>
              {allocation.current.length
                ? on.current.length + ' of ' + allocation.current.length + ' completed tasks on roadmap'
                : 'No completed tasks this period'}
            </span>
            {delta != null && (
              <small>
                {delta > 0 ? '+' : ''}
                {delta} pp vs previous
              </small>
            )}
            {mode === 'Trend' && delta != null && (
              <small className="end">Dashed line · {percent(on.priorShare)} previous</small>
            )}
          </div>
          {mode === 'Trend' ? (
            <>
              {!!allocation.current.length && (
                <StackedBarChart
                  percent
                  label="Roadmap share of completed tasks"
                  data={bars}
                  series={groups}
                  baseline={on.priorShare}
                  height={204}
                  onSelect={(i, k) => {
                    setPeriod(String(i))
                    select(k)
                  }}
                />
              )}
              {(!!allocation.current.length || !!allocation.previous.length) && (
                <div className="line ra-controls">
                  <Select
                    label="Alignment evidence"
                    value={period}
                    options={[
                      { value: 'current', label: 'Current period' },
                      { value: 'previous', label: 'Previous period' },
                      ...bars.map((b, i) => ({ value: String(i), label: b.label })),
                    ]}
                    onChange={(p) => {
                      setPeriod(p)
                      select('')
                    }}
                  />
                  {groups.map((g) => {
                    const count = bucket ? bucket.values[g.key] : (prior ? g.previous : g.current).length
                    return (
                      <Button
                        key={g.key}
                        variant="quiet"
                        aria-pressed={selection === g.key}
                        onClick={() => pick(g.key)}
                      >
                        {g.label} <strong>{count}</strong>
                      </Button>
                    )
                  })}
                </div>
              )}
            </>
          ) : (
            breakdown.map((p) => (
              <div key={p.id} className="line ra-project">
                <Button
                  className="ra-details"
                  aria-pressed={selection === 'project:' + p.id}
                  onClick={() => pick('project:' + p.id)}
                >
                  <span className="clip">
                    {p.project?.title ?? 'No available project'}
                    <small className="clip">{p.objective?.title ?? 'No linked objective'}</small>
                  </span>
                  <ProgressBar role="meter" label="On roadmap" value={p.share ?? null} color={on.color} />
                  <small>
                    {p.aligned} of {p.rows.length}
                  </small>
                  <strong>{percent(p.share)}</strong>
                </Button>
                {p.project && (
                  <Button
                    variant="quiet"
                    aria-label={'Edit project ' + p.project.title}
                    onClick={() => view.edit(p.project!)}
                  >
                    <Pencil />
                  </Button>
                )}
              </div>
            ))
          )}
          <Drilldown inline view={view} title={title} rows={rows} close={close} describe={describe} />
        </>
      )}
    </Panel>
  )
}
