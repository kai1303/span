import { useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { Button, Panel, IsometricHeatmap } from '../../../design-system'
import { moveDay } from '../../../design-system/dates'
import { activityDetails } from './activityDetails'
import type { RecordItem } from '../../../workspace'
import { shortDay } from '../activitySeries'
import type { InsightRange } from '../view'
import type { HealthData, Inspect } from './model'

export function Activity({
  data,
  range,
  inspect,
  records,
  open,
}: {
  data: HealthData
  range: InsightRange
  inspect: Inspect
  records: RecordItem[]
  open: (item: RecordItem) => void
}) {
  const [selected, day] = useState('')
  const [offset, setOffset] = useState(0)
  const end = moveDay(range.to, -offset)
  const first = moveDay(end, -89)
  const start = first < range.from ? range.from : first
  const rows = data.events.filter((r) => r.start >= start && r.start <= end)
  const checks = rows.filter((i) => i.kind === 'pulse')
  const meetings = rows.filter((i) => i.kind === 'meeting')
  const points = rows.map((r) => ({ date: r.start, value: 1 }))
  const counts = new Map<string, number>()
  for (const { date } of points) counts.set(date, (counts.get(date) ?? 0) + 1)
  const peak = [...counts].sort((a, b) => b[1] - a[1])[0]
  const details = (date: string) =>
    activityDetails(rows, date).map(({ item, ...info }) =>
      records.includes(item)
        ? { ...info, onOpen: () => open(item) }
        : { ...info, caption: info.caption + ' · Sample' },
    )
  return (
    <Panel className="pane ins-panel th-activity">
      <div className="th-map">
        <div className="line ins-head">
          <h2>Team activity</h2>
          <small>{data.onlyPulse ? 'Filtered check-ins' : 'Check-ins + completed 1:1s'}</small>
          {range.days > 90 && (
            <div className="line end">
              <Button
                variant="quiet"
                aria-label="Earlier activity"
                disabled={start === range.from}
                onClick={() => {
                  day('')
                  setOffset(offset + 90)
                }}
              >
                <ChevronLeft />
              </Button>
              <small>
                {shortDay(start)} – {shortDay(end)}
              </small>
              <Button
                variant="quiet"
                aria-label="Later activity"
                disabled={!offset}
                onClick={() => {
                  day('')
                  setOffset(offset - 90)
                }}
              >
                <ChevronRight />
              </Button>
            </div>
          )}
        </div>
        <IsometricHeatmap
          label="Team activity by day"
          unit=" events"
          data={points}
          startDate={start}
          endDate={end}
          selected={selected}
          details={details}
          onSelect={day}
        />
      </div>
      <div className="th-totals">
        <div>
          <small>{range.days > 90 ? 'Events in view' : 'Total events'}</small>
          <strong>{rows.length}</strong>
        </div>
        <Button className="line" disabled={!checks.length} onClick={() => inspect('Check-ins', checks)}>
          Check-ins <span className="end">{checks.length}</span>
        </Button>
        {!data.onlyPulse && (
          <Button
            className="line"
            disabled={!meetings.length}
            onClick={() => inspect('Completed 1:1s', meetings)}
          >
            Completed 1:1s <span className="end">{meetings.length}</span>
          </Button>
        )}
        {peak && (
          <Button className="line" onClick={() => day(peak[0])}>
            Peak day{' '}
            <span className="end">
              {shortDay(peak[0])} · {peak[1]}
            </span>
          </Button>
        )}
      </div>
    </Panel>
  )
}
