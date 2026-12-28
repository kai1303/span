import {
  AlarmClock,
  ArrowUpRight,
  CalendarClock,
  ChevronDown,
  Clock3,
  GitPullRequest,
  ListTodo,
} from 'lucide-react'
import type { ReactNode } from 'react'
import { Button, Collapse } from '../../../design-system/primitives'
import { useRecordRows } from '../../../collections/useRecordRows'
import type { SummaryProps } from '../../contracts'
import { dayLabel } from './Panel'
import type { Reminder } from './priorityQueue'

export function ReminderRow({
  row,
  index,
  highlight,
  advice,
  selected,
  toggle,
  today,
  open,
}: Pick<SummaryProps, 'open' | 'today'> & {
  row: Reminder
  index: number
  advice?: ReactNode
  selected: boolean
  toggle: () => void
  highlight?: Pick<
    React.HTMLAttributes<HTMLButtonElement>,
    'onPointerEnter' | 'onPointerLeave' | 'onFocus' | 'onBlur'
  >
}) {
  const record = useRecordRows()
  const item = row.reminder
  const Icon =
    item.kind === 'meeting'
      ? CalendarClock
      : item.kind === 'decision'
        ? GitPullRequest
        : row.day && row.day < today
          ? AlarmClock
          : item.kind === 'issue'
            ? ListTodo
            : Clock3
  return (
    <article>
      <div className="mg-reminder">
        <Button className="eh-row eb-row" {...record(item)} {...highlight} onClick={() => open(item)}>
          <small className="mg-number" aria-hidden>
            {String(index + 1).padStart(2, '0')}
          </small>
          <span className="eb-type">
            <Icon />
          </span>
          <span className="clip eb-title">{item.title}</span>
          <small className="clip eb-meta">{row.context}</small>
          <small className="eb-date">
            {item.kind === 'meeting' && item.start === today
              ? item.time
              : row.day && dayLabel(row.day, today)}
          </small>
          <ArrowUpRight />
        </Button>
        {advice && (
          <Button
            variant="quiet"
            aria-label="Recommendation"
            aria-description={item.title}
            aria-expanded={selected}
            onClick={toggle}
          >
            <ChevronDown />
          </Button>
        )}
      </div>
      {advice && (
        <Collapse open={selected}>
          <div className="eb-detail">{advice}</div>
        </Collapse>
      )}
    </article>
  )
}
