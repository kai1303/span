import { Button, Panel, TrendChart } from '../../../design-system'
import { formatValue, goalLabel, statusColor, type Reading } from './model'
import { highlights } from './summary'

export type MetricActions = { rows: Reading[]; inspect: (row: Reading) => void }

export function Change({ row: r }: { row: Reading }) {
  if (!r.change) return <small title="No reading in the preceding period">No baseline</small>
  return (
    <span className="im-delta" title={'Compared with ' + r.previous!.date} data-improved={r.improvement}>
      {r.change}
    </span>
  )
}

export function Highlights({ rows, inspect }: MetricActions) {
  const cards = highlights(rows)
  return (
    <Panel className="pane im-cards" aria-label="Key metrics" data-count={cards.length}>
      {cards.map((r) => (
        <Button data-record-link={r.item.id} key={r.item.id} onClick={() => inspect(r)}>
          <span className="line im-title">
            <i style={{ background: statusColor(r.status) }} />
            <span className="clip">{r.item.title}</span>
          </span>
          <div className="line im-value">
            <strong>{formatValue(r.value, r.unit)}</strong>
            {r.data.length > 1 && (
              <div className="io-spark">
                <TrendChart label={r.item.title} compact data={r.data} unit={r.unit} />
              </div>
            )}
          </div>
          <div className="line im-foot">
            {r.value != null ? <Change row={r} /> : <small>No reading</small>}
            {r.item.goal != null && <small className="end">Goal {goalLabel(r)}</small>}
          </div>
        </Button>
      ))}
    </Panel>
  )
}
