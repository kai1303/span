import { ChevronRight } from 'lucide-react'
import { Anchor, Metrics, Panel, StackedBar3D, EmptyState } from '../../design-system'
import { Drilldown, useDrilldown } from './Drilldown'
import { bucketDays, dailyActivity, series } from './activitySeries'
import { telemetry, completedIn } from './activity'
import { duration, insightsPath } from './view'
import type { InsightProps } from './Summary'

export function DeliveryNumbers(props: InsightProps) {
  const { items, days, from, to } = props
  const { selection, select, close } = useDrilldown()
  const stats = telemetry(items, to, days)
  const selected = stats.find((s) => s.id === selection)
  const rows = selected ? completedIn(items, from, to).filter((i) => i.kind === selection) : []
  return (
    <div>
      <Metrics
        items={stats}
        comparisonLabel={'in prior ' + duration(days)}
        selected={selection}
        onSelect={(id) => select(id === selection ? '' : id)}
      />
      <Drilldown view={props} title={selected?.label} rows={rows} close={close} />
    </div>
  )
}
export function Throughput(props: InsightProps) {
  const { items, to, days, page, custom } = props
  const data = dailyActivity(items, to, days)
  const label =
    data.length === days ? 'Daily completions' : 'Completions by ' + bucketDays(days) + '-day period'
  return (
    <Panel className="pane ins-panel">
      <div className="line ins-head">
        <h2>{label}</h2>
        {page === 'insights' ? (
          <Anchor className="quiet end" href={'#/' + insightsPath('metrics', custom ? props : days)}>
            Metrics <ChevronRight />
          </Anchor>
        ) : (
          <small className="end">{duration(days)}</small>
        )}
      </div>
      {data.some((d) => Object.keys(d.values).length) ? (
        <StackedBar3D label={label} data={data} series={series} height={182} integers />
      ) : (
        <EmptyState variant="inline">No work completed in this period</EmptyState>
      )}
    </Panel>
  )
}
