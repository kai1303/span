import type { StageScope } from './efficiency'
import { sessionAction } from './SessionAction'
import { useState } from 'react'
import { Switcher, FunnelChart, RankedTrends, ReliabilityStrip } from '../../design-system'
import { MetricPanel } from './MetricPanel'
import { buckets, compact, duration, type SessionMetric } from './metrics'
import { milestones, reliability, sorts, stageRanking } from './operationalMetrics'
import type { Focus } from './metricAnalysis'

export type ChartProps = {
  rows: SessionMetric[]
  select: (label: string, rows: SessionMetric[], focus?: Focus) => void
}
export type PeriodProps = ChartProps & { days: number; now: number }
export function SessionFunnel({ rows, select }: ChartProps) {
  const steps = milestones(rows)
  return (
    <MetricPanel heading="Session funnel">
      <FunnelChart
        continuous
        label="Progress to PR"
        steps={steps.map((s) => ({ name: s.name, count: s.rows.length }))}
        renderSelection={(step) => {
          const selected = steps.find((s) => s.name === step?.name)
          return selected && sessionAction(select, 'Reached ' + selected.name, selected.rows)
        }}
      />
      <small>Each session counts once. Open sessions can still reach the next stage.</small>
    </MetricPanel>
  )
}

export function StageRanking({
  rows,
  now,
  days,
  select,
  scope,
  chooseStage,
}: PeriodProps & { scope: StageScope; chooseStage: (v: StageScope) => void }) {
  const [sort, sortBy] = useState<(typeof sorts)[number]>('Time')
  const dates = buckets([], now, days)
  const items = stageRanking(rows, now, days, sort)
  const selected = items.find((item) => item.role === scope)
  return (
    <MetricPanel
      onKeyDown={(e) => {
        if (e.key === 'Escape') chooseStage('all')
      }}
      heading={
        <div className="line sf-wrap">
          <h2>Stage ranking</h2>
          <Switcher label="Rank stages by" options={sorts} value={sort} onChange={sortBy} fit />
        </div>
      }
    >
      <RankedTrends
        label={'Stages by ' + sort}
        describe={(index, v) =>
          dates[index].label +
          ' · ' +
          (v == null
            ? 'No measurement'
            : sort === 'Time'
              ? duration(v)
              : compact(v) + ' ' + sort.toLowerCase())
        }
        selected={selected?.name}
        onSelect={(name) =>
          chooseStage(name === selected?.name ? 'all' : items.find((i) => i.name === name)!.role)
        }
        items={items.map((item) => ({
          ...item,
          display:
            (sort === 'Time' ? duration(item.value) : compact(item.value)) +
            (item.partial && item.value != null ? ' · partial' : ''),
        }))}
      />
      <div className="line sf-wrap">
        <small>
          {sort === 'Time'
            ? 'Total work, including concurrent visits'
            : sort === 'Retries'
              ? 'Repeated stage visits'
              : 'Measured tokens'}{' '}
          · By session start
        </small>
        {selected && sessionAction(select, selected.name, selected.rows, { role: selected.role })}
      </div>
    </MetricPanel>
  )
}

export function Reliability({ rows, now, days, select }: PeriodProps) {
  return (
    <MetricPanel>
      <ReliabilityStrip
        heading={<h2>Daily reliability</h2>}
        caption={'Last ' + days + ' days'}
        series={(['testing', 'review'] as const).map((role) => {
          const data = reliability(rows, now, days, role)
          const name = role === 'testing' ? 'Testing' : 'Review'
          return {
            label: name,
            days: data,
            renderSelection: (i) =>
              sessionAction(select, name + ' · ' + data[i].label, [...data[i].rows], { role }),
          }
        })}
      />
      <div className="line sf-wrap">
        <small>
          All recorded attempts by start day, including retries. Amber indicates failures. Gaps have no
          result.
        </small>
      </div>
    </MetricPanel>
  )
}
