import { ArrowUpRight, Pencil } from 'lucide-react'
import { Button, Modal, TrendChart } from '../../../design-system'
import { formatValue, goalLabel, statusColor, type Reading } from './model'
import type { InsightProps } from '../Summary'
import { Change } from './Highlights'

export function MetricHistory({
  row: r,
  view,
  close,
  sample,
}: {
  row: Reading
  sample: boolean
  view: InsightProps
  close: () => void
}) {
  const { item, data, previous, unit } = r
  return (
    <Modal
      title={item.title}
      onClose={close}
      footer={
        sample ? (
          <small>Sample metric · Preview only</small>
        ) : (
          <>
            <Button variant="quiet" onClick={() => view.open(item)}>
              <ArrowUpRight />
              Open record
            </Button>
            <Button variant="primary" onClick={() => view.edit(item)}>
              <Pencil />
              Edit metric
            </Button>
          </>
        )
      }
    >
      <div className="im-history">
        <small>
          {r.project} · {r.group} · {view.from} – {view.to}
        </small>
        <div className="line im-value">
          <strong>{formatValue(r.value, unit)}</strong>
          {r.value != null && <Change row={r} />}
          <span className="end" style={{ color: statusColor(r.status) }}>
            {r.status}
          </span>
        </div>
        {item.goal != null && (
          <div className="line">
            Target {goalLabel(r)} <small>{r.distance}</small>
          </div>
        )}
        {data.length > 1 && <TrendChart label={item.title} data={data} unit={unit} goal={item.goal} />}
        <h2>Reading history</h2>
        {!data.length && <small>No readings in this period</small>}
        {data
          .slice()
          .reverse()
          .map((p) => (
            <div className="line im-log" key={p.date}>
              <span>{p.date}</span>
              <span className="end">{formatValue(p.value, unit)}</span>
            </div>
          ))}
        {previous && (
          <small>
            Prior period · {previous.date} · {formatValue(previous.value, unit)}
          </small>
        )}
      </div>
    </Modal>
  )
}
