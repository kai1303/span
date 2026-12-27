import { Button, Popover } from '../../design-system/primitives'
import { dateKey } from '../../design-system/dates'
import { shortDate } from '../../collections/labels'
import type { SummaryProps } from '../contracts'
import type { Member } from './roster'
import './work-metrics.css'

type Props = Pick<SummaryProps, 'today' | 'open'> & { member: Member }

export function WorkMetrics({ member, today, open }: Props) {
  const { person, work, overdue, done } = member
  const metrics = [
    { label: 'Open', records: work },
    { label: 'Overdue', records: overdue },
    { label: 'Done · 30d', records: done },
  ]
  return (
    <div className="pt-metrics">
      {metrics.map(({ label, records }) => {
        const title = records === done ? 'Completed in the last 30 days' : label
        const name = person.title + ' · ' + title
        const count = records.length
        return (
          <Popover
            key={label}
            className="pt-count"
            label={name}
            valueLabel={String(count)}
            disabled={!count}
            surface="pt-work-list"
            trigger={
              <>
                <strong>{count}</strong>
                <small>{label}</small>
              </>
            }
          >
            {(close) => (
              <>
                <small>
                  {title} · {count}
                </small>
                {records.map((row) => {
                  const date =
                    records === done && row.completedAt ? dateKey(new Date(row.completedAt)) : row.target
                  return (
                    <Button
                      key={row.id}
                      className="line"
                      onClick={() => {
                        close()
                        open(row)
                      }}
                    >
                      <span>{row.title}</span>
                      <small className="end">{shortDate(date, today) || row.status}</small>
                    </Button>
                  )
                })}
              </>
            )}
          </Popover>
        )
      })}
    </div>
  )
}
