import { useState } from 'react'
import { ChevronRight } from 'lucide-react'
import { Area3D, Button, Panel, Select, TrendChart, GroupedBars } from '../../../design-system'
import { formatValue, statusColor, type Reading } from './model'
import { byUnit } from './summary'
import type { MetricActions } from './Highlights'
import { shortDay } from '../activitySeries'

const day = (n: number) =>
  new Date(n).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })

function TimeSeries({ rows }: { rows: Reading[] }) {
  const unit = rows[0].unit
  if (rows.length === 1) {
    const r = rows[0]
    return <TrendChart label={r.item.title} data={r.data} goal={r.item.goal} unit={unit} />
  }
  return (
    <Area3D
      label="Metric history"
      height={150}
      formatX={day}
      formatValue={(n) => formatValue(n, unit)}
      series={rows.map((r) => ({
        id: r.item.id,
        label: r.item.title,
        points: r.data.map((p) => ({ x: Date.parse(p.date), y: p.value })),
      }))}
    />
  )
}

function TargetBars({ rows, inspect }: MetricActions) {
  const hasGoal = rows.some((r) => r.item.goal != null)
  return (
    <>
      <GroupedBars
        label="Latest readings and targets"
        unit={rows[0].unit}
        series={['Latest', 'Target']}
        onSelect={(index) => inspect(rows[index])}
        data={rows.map((r) => ({ label: r.item.title, first: r.value!, second: r.item.goal ?? undefined }))}
      />
      <div className="line im-legend">
        <small>Latest</small>
        {hasGoal && <small>Target</small>}
      </div>
    </>
  )
}

type Props = MetricActions & { label: string; bars: boolean }
export function PerformanceChart({ label, rows, bars, inspect }: Props) {
  const [choice, choose] = useState<string>()
  const groups = byUnit(rows)
  const [unit, group] = groups.find(([key]) => key === choice) ?? groups[0]
  const series = group.filter((r) => (bars ? r.value != null : r.data.length > 1))
  const showSeries = series.length > 0 && (!bars || series.length > 1 || series[0].item.goal != null)
  const compact = group.length === 1
  return (
    <Panel className="pane ins-panel im-performance">
      <div className="line ins-head">
        <h2>{compact && groups.length === 1 ? group[0].item.title : label}</h2>
        {groups.length > 1 ? (
          <Select
            label={label + ' units'}
            value={unit}
            options={groups.map(([value]) => ({ value, label: value || 'Count' }))}
            onChange={choose}
            className="end cr-filter ins-choose"
          />
        ) : (
          compact && <small className="end">{group[0].group}</small>
        )}
      </div>
      {showSeries && (bars ? <TargetBars rows={series} inspect={inspect} /> : <TimeSeries rows={series} />)}
      <div className="im-chart-links">
        {group.map((r) => (
          <Button
            data-record-link={r.item.id}
            key={r.item.id}
            className="line ins-row"
            onClick={() => inspect(r)}
          >
            <span className="clip">
              {compact && groups.length === 1
                ? r.data.length === 1
                  ? '1 reading · ' + shortDay(r.data[0].date)
                  : r.data.length + ' readings'
                : r.item.title}
            </span>
            <span className="end">{formatValue(r.value, r.unit)}</span>
            <small style={{ color: statusColor(r.status) }}>{r.distance ?? r.status}</small>
            <ChevronRight />
          </Button>
        ))}
      </div>
    </Panel>
  )
}
