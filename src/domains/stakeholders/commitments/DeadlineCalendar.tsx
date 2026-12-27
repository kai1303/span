import { useState, type ComponentProps } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { Button, Calendar, type CalendarEvent } from '../../../design-system'
import { parseDay } from '../../../design-system/dates'
import { isOpen, overdueDays } from './commitments'
import { deadlineSchedule } from './deadlines'
import { CommitmentRows } from './CommitmentRows'

type Props = ComponentProps<typeof CommitmentRows> & { onNavigate: () => void }
export function DeadlineCalendar(props: Props) {
  const { rows, today } = props
  const [selection, set] = useState<{ day: string; dates: string }>()
  const { day, key, previous, next, due, undated } = deadlineSchedule(rows, today, selection)
  const choose = (date: string) => {
    props.onNavigate()
    set({ day: date, dates: key })
  }
  const events: CalendarEvent[] = rows
    .filter((r) => r.target)
    .map((item) => ({
      id: item.id,
      title: item.title,
      date: item.target,
      tone: !isOpen(item) ? 'mint' : overdueDays(item, today) ? 'amber' : 'violet',
    }))
  return (
    <div className="cm-calendar">
      <Calendar showAgenda={false} value={day} onChange={choose} events={events} today={today} />
      <div>
        <div className="line cm-day">
          <h2 aria-live="polite">
            {parseDay(day).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })}
          </h2>
          <small>{due.length} due</small>
          <Button
            variant="quiet"
            className="end"
            aria-label="Previous deadline"
            disabled={!previous}
            onClick={() => previous && choose(previous)}
          >
            <ChevronLeft />
          </Button>
          <Button
            variant="quiet"
            aria-label="Next deadline"
            disabled={!next}
            onClick={() => next && choose(next)}
          >
            <ChevronRight />
          </Button>
        </div>
        {due.length ? <CommitmentRows {...props} rows={due} /> : <small>No commitments due this day</small>}
        {!!undated.length && (
          <>
            <h2 className="cm-day">
              No deadline <small>{undated.length}</small>
            </h2>
            <CommitmentRows {...props} rows={undated} />
          </>
        )}
      </div>
    </div>
  )
}
