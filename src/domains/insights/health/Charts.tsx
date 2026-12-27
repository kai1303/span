import { Area3D, Panel, StackedBar3D } from '../../../design-system'
import { dimension, type HealthData, type Inspect } from './model'
import { pulseName } from '../overviewData'
const day = (n: number) =>
  new Date(n).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })
export function Charts({ data, inspect }: { data: HealthData; inspect: Inspect }) {
  const signals = data.signals.filter((s) => s.count)
  if (data.history.length < 2) return null
  const period = data.weekly ? 'Weekly' : 'Daily'
  const trend = signals.some((s) => s.data.length > 1)
  return (
    <div className={trend ? 'ins-pair ins-wide th-charts' : 'th-charts'}>
      {trend && (
        <Panel className="pane ins-panel">
          <div className="line ins-head">
            <h2>Pulse trends</h2>
            <small className="end">{period} average · 1–5</small>
          </div>
          <Area3D
            label={period + ' check-in ratings'}
            height={160}
            formatX={day}
            series={signals.map((s) => ({
              id: s.label,
              label: s.name,
              color: s.color,
              points: s.data.map((p) => ({ x: Date.parse(p.date), y: p.value })),
            }))}
          />
        </Panel>
      )}
      <Panel className="pane ins-panel">
        <div className="line ins-head">
          <h2>Rating distribution</h2>
          <small className="end">Check-ins</small>
        </div>
        <StackedBar3D
          key={signals.map((s) => s.label).join()}
          label="Check-ins by rating"
          data={data.distribution}
          series={signals.map((s) => ({ key: s.label, label: s.name, color: s.color }))}
          integers
          height={160}
          onSelect={(i, key) =>
            inspect(
              pulseName(key) + ' · ' + (i + 1) + '/5',
              data.history.filter((r) => r.value === i + 1 && dimension(r) === key),
            )
          }
        />
      </Panel>
    </div>
  )
}
