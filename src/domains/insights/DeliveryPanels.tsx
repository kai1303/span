import { ChevronRight } from 'lucide-react'
import { Button, Donut3D, Panel, StackedBar3D, EmptyState } from '../../design-system'
import { healthLevels } from '../delivery/domain'
import { colors } from '../delivery/colors'
import { series } from './activitySeries'
import { Drilldown, useDrilldown } from './Drilldown'
import type { OverviewProps } from './Scorecard'

export function DeliveryPanels({ view, data }: OverviewProps) {
  const { selection, select, close } = useDrilldown()
  const { done, projects, deadlines, historical, bars, buckets } = data
  const groups = historical
    ? [
        { label: 'On time', rows: deadlines.onTime, color: 'var(--positive)' },
        { label: 'Late', rows: deadlines.late, color: 'var(--negative)' },
        { label: 'Unknown timing', rows: deadlines.unknown, color: 'var(--muted)' },
      ]
    : healthLevels.map((label) => ({
        label,
        rows: projects.filter((p) => p.health === label).map((p) => p.row),
        color: colors[label],
      }))
  const selected = groups.find((g) => g.label === selection)
  const [index, key] = selection.split('/')
  const bucket = buckets[Number(index)]
  const kind = series.find((s) => s.key === key)
  const title =
    selected?.label ??
    (selection === 'all'
      ? 'Completed work'
      : kind
        ? kind.label + ' · ' + bars[Number(index)].label
        : undefined)
  const rows = selected?.rows ?? (kind ? bucket.rows.filter((r) => r.kind === key) : done)
  const flag = projects.find((p) => p.health === 'Off track') ?? projects.find((p) => p.health === 'At risk')
  return (
    <div>
      <div className="ins-pair ins-wide io-charts">
        <Panel className="pane ins-panel">
          <div className="line ins-head">
            <h2>Delivery trends</h2>
            <Button variant="quiet" className="end" onClick={() => select('all')}>
              {done.length} completed <ChevronRight />
            </Button>
          </div>
          {done.length ? (
            <StackedBar3D
              label="Completed work by type"
              data={bars}
              series={series}
              height={185}
              integers
              onSelect={(i, k) => select(i + '/' + k)}
            />
          ) : (
            <EmptyState variant="inline">No completed work in this period</EmptyState>
          )}
        </Panel>
        <Panel className="pane ins-panel">
          <div className="line ins-head">
            <h2>{historical ? 'Completion timing' : 'Project health'}</h2>
            {!historical && <small className="end">Today</small>}
          </div>
          {groups.some((g) => g.rows.length) ? (
            <Donut3D
              label={historical ? 'Completions by timing' : 'Active projects by health'}
              data={groups.map((g) => ({ ...g, value: g.rows.length }))}
              selected={selection}
              onSelect={(label) => (label === selection ? close() : select(label))}
            />
          ) : (
            <EmptyState variant="inline">{historical ? 'No completions' : 'No active projects'}</EmptyState>
          )}
          {!historical && flag && !selected && (
            <Button
              data-record-link={flag.row.id}
              className="line ins-row"
              onClick={() => view.open(flag.row)}
            >
              <span className="clip">{flag.row.title}</span>
              <small className="end" style={{ color: colors[flag.health] }}>
                {flag.health}
              </small>
              <ChevronRight />
            </Button>
          )}
        </Panel>
      </div>
      <Drilldown view={view} title={title} rows={rows} close={close} />
    </div>
  )
}
