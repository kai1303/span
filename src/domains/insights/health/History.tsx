import { useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { Button, Modal, Panel } from '../../../design-system'
import type { RecordItem } from '../../../workspace'
import { pulseName } from '../overviewData'
import { shortDay } from '../activitySeries'
import { dimension } from './model'

export type Detail = { title: string; rows: RecordItem[] }
type Props = { rows: RecordItem[]; projects: Map<string, string>; open: (r: RecordItem) => void }
export function History({ rows, projects, open }: Props) {
  const [offset, setOffset] = useState(0)
  const start = offset >= rows.length ? 0 : offset
  const end = Math.min(start + 6, rows.length)
  return (
    <Panel className="pane ins-panel">
      <div className="line ins-head">
        <h2>Check-in history</h2>
        {rows.length > 6 && (
          <div className="line end">
            <small>
              {start + 1}–{end} of {rows.length}
            </small>
            <Button
              variant="quiet"
              aria-label="Newer check-ins"
              disabled={!start}
              onClick={() => setOffset(start - 6)}
            >
              <ChevronLeft />
            </Button>
            <Button
              variant="quiet"
              aria-label="Older check-ins"
              disabled={end === rows.length}
              onClick={() => setOffset(end)}
            >
              <ChevronRight />
            </Button>
          </div>
        )}
      </div>
      {!rows.length && <small>No check-ins match this date range and filters.</small>}
      {rows.slice(start, end).map((r) => (
        <Button data-record-link={r.id} className="ins-row th-entry" key={r.id} onClick={() => open(r)}>
          <small>{shortDay(r.start)}</small>
          <span className="clip">{r.title}</span>
          <small className="clip">{projects.get(r.projectId) || 'Team'}</small>
          <span>{pulseName(dimension(r))}</span>
          <span>{r.value} / 5</span>
        </Button>
      ))}
    </Panel>
  )
}
export function Details({
  detail,
  samples,
  close,
  open,
}: {
  detail: Detail
  samples: RecordItem[]
  close: () => void
  open: Props['open']
}) {
  return (
    <Modal title={detail.title} onClose={close}>
      <div className="th-detail">
        {!detail.rows.length && <small>No matching activity on this day.</small>}
        {detail.rows.map((r) => {
          const sample = samples.some((s) => s.id === r.id)
          const label =
            r.kind === 'pulse'
              ? pulseName(dimension(r)) + ' · ' + r.value + '/5'
              : r.kind === 'meeting'
                ? 'Completed 1:1'
                : r.status
          return (
            <Button
              className="line"
              key={r.id}
              disabled={sample}
              onClick={() => {
                close()
                open(r)
              }}
            >
              <span className="clip">
                {r.title}
                <small>
                  {label}
                  {sample ? ' · Sample only' : ''}
                </small>
              </span>
              <small className="end">
                {r.kind === 'pulse' || r.kind === 'meeting'
                  ? shortDay(r.start)
                  : r.target
                    ? 'Due ' + shortDay(r.target)
                    : ''}
              </small>
            </Button>
          )
        })}
      </div>
    </Modal>
  )
}
