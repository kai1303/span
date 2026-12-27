import { useRecordRows } from '../../../collections/useRecordRows'
import type { RecordItem } from '../../../workspace'
import { ChevronRight } from 'lucide-react'
import { Button, Panel, TrendChart } from '../../../design-system'
import { formatValue, goalLabel, statusColor } from './model'
import { Change, type MetricActions } from './Highlights'

export function MetricLibrary({
  rows,
  inspect,
  history,
  samples,
  total,
  days,
}: MetricActions & {
  history: MetricActions['inspect']
  samples: RecordItem[]
  total: number
  days: number
}) {
  const rowProps = useRecordRows()
  return (
    <Panel className="pane ins-panel im-library">
      <div className="line ins-head">
        <h2>Metric library</h2>
        <small aria-live="polite">
          {rows.length} of {total}
        </small>
        <small className="end">
          vs prior {days} {days === 1 ? 'day' : 'days'}
        </small>
      </div>
      <div className="im-grid im-labels" aria-hidden="true">
        <span>Metric</span>
        <span>Latest</span>
        <span>Target</span>
        <span>Trend</span>
        <span>Change</span>
        <span>Status</span>
      </div>
      {rows.map((r) => (
        <Button
          {...(!samples.includes(r.item) && rowProps(r.item, () => history(r)))}
          className="im-grid im-row"
          key={r.item.id}
          onClick={() => inspect(r)}
        >
          <span className="im-name">
            <span>{r.item.title}</span>
            <small>
              {r.project} · {r.group}
            </small>
          </span>
          <span className="im-latest">{formatValue(r.value, r.unit)}</span>
          <span className="im-target">{goalLabel(r)}</span>
          <span className="im-trend">
            {r.data.length > 1 ? (
              <TrendChart compact data={r.data} label={r.item.title} unit={r.unit} />
            ) : (
              <small>{r.data.length ? '1 reading' : '—'}</small>
            )}
          </span>
          <span className="im-compare">{r.value != null ? <Change row={r} /> : '—'}</span>
          <span className="im-state" style={{ color: statusColor(r.status) }}>
            {r.status}
          </span>
          <ChevronRight />
        </Button>
      ))}
    </Panel>
  )
}
