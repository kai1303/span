import { useState } from 'react'
import {
  Button,
  Select,
  StackedBarChart,
  BubbleChart,
  SankeyChart,
  flowSelection,
  sankeyLayout,
} from '../../design-system'
import { median } from '../workspace/github'
import { timestamp } from '../operations/domain'
import { cycleBars, reviewGrid, journeyPaths } from './flowSeries'
import { elapsed, hour, type Journey } from './flowTypes'
import { middle, type FlowData } from './flowData'
import { JourneyList } from './JourneyList'
import { useDrilldown, Drilldown } from './Drilldown'
import type { InsightProps } from './Summary'

type Props = { view: InsightProps; data: FlowData }
function Evidence({
  rows,
  title,
  view,
  close,
}: {
  rows: Journey[]
  title: string
  view: InsightProps
  close: () => void
}) {
  return (
    <div className="fi-evidence">
      <div className="line">
        <h2>{title}</h2>
        <small>{rows.length}</small>
        <Button variant="quiet" className="end" onClick={close}>
          Close
        </Button>
      </div>
      <JourneyList view={view} rows={rows} />
    </div>
  )
}
const metrics = [
  ['pickup', 'Pickup'],
  ['review', 'Review'],
  ['merge', 'Approval to merge'],
  ['deploy', 'Merge to production'],
  ['lead', 'Task to production'],
] as const
export function Cycle({ view, data }: Props) {
  const [scope, change] = useState('merge')
  const { selection, select, close } = useDrilldown(scope)
  const { merged, prior } = data
  const { bars, series, count, summary } = cycleBars(merged, view, scope === 'production')
  const bucket = bars.find((b) => b.label === selection)
  const metric = metrics.find(([key]) => key === selection)
  const rows = bucket?.rows ?? (metric ? merged.filter((j) => j[metric[0]] != null) : merged)
  return (
    <>
      <div className="fi-stats">
        {metrics.map(([key, label]) => {
          const prev = middle(prior, key)
          const n = merged.filter((j) => j[key] != null).length
          return (
            <Button key={key} aria-pressed={selection === key} onClick={() => select(key)}>
              <span>{label}</span>
              <strong>{elapsed(middle(merged, key))}</strong>
              <small>
                {n} PRs · prior {elapsed(prev)}
              </small>
            </Button>
          )
        })}
      </div>
      <div className="line fi-wrap fi-tools">
        <Select
          label="Cycle ends at"
          value={scope}
          onChange={change}
          options={[
            { value: 'merge', label: 'Through merge' },
            { value: 'production', label: 'Through production' },
          ]}
        />
        <small>Mean hours · {count} complete timelines</small>
        <Button variant="quiet" className="end" onClick={() => select('all')}>
          {merged.length} merged PRs
        </Button>
      </div>
      {count ? (
        <StackedBarChart
          label="Mean hours by stage"
          height={217}
          data={bars}
          series={series}
          summary={summary}
          unit="h"
          onSelect={(i) => select(bars[i].label)}
        />
      ) : (
        <p>No complete timelines. Check merged PRs for missing events.</p>
      )}
      {selection && (
        <Evidence
          rows={rows}
          title={bucket?.label ?? metric?.[1] ?? 'Merged PRs'}
          view={view}
          close={close}
        />
      )}
    </>
  )
}

export function Reviews({ view, data }: Props) {
  const [group, change] = useState('Repository')
  const { selection, select, close } = useDrilldown(group)
  const entries = reviewGrid(data.merged, group === 'Team')
  const labels = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
  const [name, day] = selection.split(':')
  const cell = entries.find((r) => r.name === decodeURIComponent(name))?.days[Number(day)]
  const rows = cell?.rows ?? (selection === 'changes' ? data.rework : data.waiting)
  return (
    <>
      <div className="line fi-tools fi-wrap">
        <Select
          label="Review breakdown"
          value={group}
          onChange={change}
          options={['Repository', 'Team'].map((label) => ({ value: label, label }))}
        />
        {data.live && (
          <Button variant="quiet" aria-pressed={selection === 'queue'} onClick={() => select('queue')}>
            {data.waiting.length} awaiting review
          </Button>
        )}
        <Button variant="quiet" aria-pressed={selection === 'changes'} onClick={() => select('changes')}>
          Changes requested · {data.rework.length} of {data.reviewed.length} reviewed{' '}
          {data.reviewed.length
            ? '(' + Math.round((100 * data.rework.length) / data.reviewed.length) + '%)'
            : ''}
        </Button>
      </div>
      <p>Median pickup by request day</p>
      {entries.length ? (
        <div className="fi-grid-scroll">
          <div className="fi-grid">
            <small>{group}</small>
            {labels.map((l) => (
              <small key={l}>{l}</small>
            ))}
            {entries.map(({ name, days }) => (
              <div key={name} className="fi-grid-row">
                <span className="clip" title={name}>
                  {name}
                </span>
                {days.map(({ value, rows }, i) => {
                  const key = encodeURIComponent(name) + ':' + i
                  return (
                    <Button
                      key={key}
                      disabled={!rows.length}
                      aria-label={[name, labels[i], elapsed(value), rows.length + ' PRs'].join(', ')}
                      aria-pressed={selection === key}
                      style={{
                        background:
                          value == null
                            ? 'var(--subtle)'
                            : 'color-mix(in srgb, var(--warning) ' +
                              Math.min(80, 10 + (value / hour) * 2) +
                              '%, var(--surface))',
                      }}
                      onClick={() => select(key)}
                    >
                      {elapsed(value)}
                    </Button>
                  )
                })}
              </div>
            ))}
          </div>
        </div>
      ) : (
        <p>No matched review requests and responses in this period.</p>
      )}
      {selection && (
        <Evidence
          title={
            cell
              ? decodeURIComponent(name) + ' · ' + labels[Number(day)]
              : selection === 'changes'
                ? 'Changes requested'
                : 'Awaiting review'
          }
          rows={rows}
          close={close}
          view={view}
        />
      )}
    </>
  )
}
export function Aging({ view, data }: Props) {
  const { selection, select, close } = useDrilldown()
  const cycles = data.done.flatMap((t) => (t.cycle == null ? [] : [t.cycle]))
  const points = data.wip.filter((t) => t.age != null && t.opened != null)
  const visible =
    selection === 'done'
      ? data.done
      : selection === 'blocked'
        ? data.blocked
        : selection === 'aged'
          ? data.aged
          : selection === 'wip'
            ? data.wip
            : data.wip.filter((t) => 'row:' + t.row.id === selection)
  const lookup = new Map(visible.map((t) => [t.row.id, t]))
  return (
    <>
      <div className="line fi-tools fi-wrap">
        {data.live && (
          <>
            <Button variant="quiet" onClick={() => select('wip')}>
              {data.wip.length} in progress
            </Button>
            <Button variant="quiet" onClick={() => select('aged')}>
              {data.aged.length} aged 7+ days
            </Button>
            <Button variant="quiet" onClick={() => select('blocked')}>
              {data.blocked.length} marked blocked
            </Button>
          </>
        )}
        <Button variant="quiet" onClick={() => select('done')}>
          Cycle {elapsed(median(cycles))} · {cycles.length} of {data.done.length} timed
        </Button>
      </div>
      {points.length > 0 && (
        <BubbleChart
          label="Aging tasks"
          xLabel="Hours since first seen"
          yLabel="Hours in progress"
          sizeLabel="Age"
          data={points.map(({ row, opened, age }) => ({
            label: row.title,
            x: Math.round((view.now.getTime() - opened!) / hour),
            y: Math.round(age! / hour),
            size: 1,
          }))}
          markers={points.map(({ row }, i) => ({
            text: String(i + 1),
            selected: selection === 'row:' + row.id,
            choose: () => select('row:' + row.id),
          }))}
        />
      )}
      {!data.live && <p>Historical range · Live work hidden</p>}
      <Drilldown
        inline
        view={view}
        close={close}
        title={selection && 'Task history'}
        rows={visible.map((t) => t.row)}
        describe={(r) => {
          const t = lookup.get(r.id)!
          return (
            (selection === 'done' ? 'Cycle ' + elapsed(t.cycle) : 'Age ' + elapsed(t.age)) +
            ' · ' +
            t.reopens +
            ' reopened · ' +
            t.events.length +
            ' stages'
          )
        }}
      />
      {selection && (
        <div className="fi-log">
          {visible.map((t) => (
            <div key={t.row.id} className="fi-history">
              <strong>{t.row.title}</strong>{' '}
              {t.events.map(([at, s]) => s + ' · ' + timestamp(at)).join(' → ') || 'No recorded transitions'}
            </div>
          ))}
        </div>
      )}
    </>
  )
}
export function Paths({ view, data }: Props) {
  const { selection, select, close } = useDrilldown()
  const rows = [...data.merged, ...data.waiting]
  if (!rows.length) return <p>No merged PRs or outstanding review requests in this selection.</p>
  const layout = sankeyLayout(journeyPaths(rows))
  const chosen = flowSelection(layout, selection)
  const ids = new Set(chosen?.ids)
  return (
    <>
      <SankeyChart
        label="PR paths from review to production"
        headings={['Review', 'Approval', 'Merge', 'Release']}
        layout={layout}
        selected={selection}
        onSelect={select}
      />
      {chosen && (
        <Evidence view={view} close={close} rows={rows.filter((j) => ids.has(j.id))} title={chosen.label} />
      )}
    </>
  )
}
