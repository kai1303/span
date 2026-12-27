import { ChevronRight } from 'lucide-react'
import { Button, Panel, TrendChart } from '../../../design-system'
import { formatValue, goalLabel, statusColor, type Reading } from './model'
import type { MetricActions } from './Highlights'
export function SingleMetric({ row: r, inspect }: { row: Reading; inspect: MetricActions['inspect'] }) {
  const previous = r.previous
  return (
    <Panel className="pane ins-panel im-single">
      <div className="line ins-head">
        <h2>{r.item.title}</h2>
        <Button variant="quiet" className="end" onClick={() => inspect(r)}>
          History <ChevronRight />
        </Button>
      </div>
      <small>
        {r.project} · {r.group}
      </small>
      <div className="line im-value">
        <strong>{formatValue(r.value, r.unit)}</strong>
        <span style={{ color: statusColor(r.status) }}>{r.status}</span>
        {r.distance && <small>{r.distance}</small>}
      </div>
      <div className="line im-log">
        Target <span className="end">{goalLabel(r)}</span>
      </div>
      {r.data.length > 1 ? (
        <TrendChart label={r.item.title} data={r.data} goal={r.item.goal} unit={r.unit} />
      ) : (
        <>
          <div className="line im-log">
            {r.data.length ? 'Reading · ' + r.data[0].date : 'No readings in this period'}
            <span className="end">{formatValue(r.value, r.unit)}</span>
          </div>
          {previous && (
            <div className="line im-log">
              Prior · {previous.date}
              <span className="end">{formatValue(previous.value, r.unit)}</span>
            </div>
          )}
        </>
      )}
    </Panel>
  )
}
