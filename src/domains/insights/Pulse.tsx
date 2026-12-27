import { Plus } from 'lucide-react'
import { Button, Panel, TrendChart } from '../../design-system'
import type { InsightProps } from './Summary'
import type { HealthData, Inspect, Snapshot } from './health/model'

type Props = { view: InsightProps; data: HealthData; inspect: Inspect; current?: Snapshot; project: string }
export function Pulse({ view, data, inspect, current, project }: Props) {
  return (
    <div className="th-kpis">
      {data.signals.map(({ name, label, color, data: points, mean, rows, delta, count }) => (
        <Panel className="pane ins-panel th-kpi" key={label}>
          <div className="line">
            <i style={{ background: color }} />
            {name}
            {!count && (
              <Button
                className="end"
                variant="quiet"
                aria-label={'Add ' + name + ' check-in'}
                onClick={() => view.create('pulse', { category: label, start: view.to, projectId: project })}
              >
                <Plus />
              </Button>
            )}
          </div>
          <div className="line ins-reading">
            {mean == null ? (
              <strong>—</strong>
            ) : (
              <Button
                className="line"
                aria-label={name + ' · ' + count + (count === 1 ? ' check-in' : ' check-ins')}
                onClick={() => inspect(name, rows)}
              >
                <strong>{mean.toFixed(1)}</strong>
                <small>/ 5</small>
              </Button>
            )}
            {points.length > 1 && (
              <div
                className="end ins-spark"
                style={label === 'Morale' ? undefined : ({ '--accent-icon': color } as React.CSSProperties)}
              >
                <TrendChart compact label={name} bounds={[1, 5]} data={points} />
              </div>
            )}
          </div>
          <small>
            {count || 'No'} check-in{count === 1 ? '' : 's'}
            {delta != null && ' · ' + (delta > 0 ? '+' : '') + delta + ' vs prior period'}
          </small>
        </Panel>
      ))}
      <Panel className="pane ins-panel th-kpi">
        <div className="line">
          <i /> {current ? '1:1 coverage' : 'Completed 1:1s'}
        </div>
        <div className="line ins-reading">
          <strong>{current ? current.scheduled : data.meetings.length}</strong>
          {current && <small>/ {current.members.length}</small>}
        </div>
        <small>{current ? 'Scheduled · Team today' : 'In selected period'}</small>
      </Panel>
    </div>
  )
}
