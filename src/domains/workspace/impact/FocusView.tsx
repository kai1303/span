import { LoadingIndicator } from '../../../design-system/primitives'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { Button, Panel, ProgressBar, Notice, Anchor } from '../../../design-system'
import { moveDay, parseDay } from '../../../design-system/dates'
import { duration } from '../../../design-system/home/schedule'
import type { RecordItem } from '../../../workspace'
import { useCalendarEvents } from '../calendarClient'
import { blank, type Log } from './model'
import { focusTotals, focusWeek } from './focus'

export function FocusView({
  offset,
  move,
  items,
  today,
  logs,
  edit,
}: {
  offset: number
  move: (offset: number) => void
  items: RecordItem[]
  today: string
  logs: Log[]
  edit: (log: Log) => void
}) {
  const end = moveDay(today, offset)
  const { events, loading, warning } = useCalendarEvents(today)
  const days = focusWeek(items, [...events.values()], logs, end)
  const total = focusTotals(days)
  return (
    <div className="impact-stack">
      <div className="line">
        <h2>Focus time</h2>
        <div className="line end">
          <Button variant="icon" aria-label="Previous seven days" onClick={() => move(offset - 7)}>
            <ChevronLeft />
          </Button>
          <small>
            {days[0].date} – {end}
          </small>
          <Button
            variant="icon"
            aria-label="Next seven days"
            disabled={!offset}
            onClick={() => move(offset + 7)}
          >
            <ChevronRight />
          </Button>
        </div>
      </div>
      {warning && <Notice>{warning}</Notice>}
      {offset < -84 && <Notice>Older Google Calendar events may be outside the available window.</Notice>}
      {loading && <LoadingIndicator block label="Loading calendar" />}
      <Panel className="impact-summary pane">
        <div>
          <small>Meeting load</small>
          <strong>{duration(total.meeting)}</strong>
        </div>
        <div>
          <small>Gaps under 30 min</small>
          <strong>{duration(total.short)}</strong>
        </div>
        <div>
          <small>Actual / planned</small>
          <strong>{total.count ? duration(total.actual) + ' / ' + duration(total.planned) : '—'}</strong>
        </div>
        <div>
          <small>Interruptions</small>
          <strong>{total.count ? total.interruptions : '—'}</strong>
        </div>
      </Panel>
      <small>
        {total.count} of 7 days logged. Actual vs. planned totals and interruptions use logged days only.
      </small>
      <Panel className="pane impact-list">
        {days
          .slice()
          .reverse()
          .map((d) => (
            <div key={d.date} className="impact-day">
              <strong>
                {parseDay(d.date).toLocaleDateString('en-US', {
                  weekday: 'short',
                  month: 'short',
                  day: 'numeric',
                })}
              </strong>
              <div>
                <small>
                  {duration(d.meeting)} meetings · {duration(d.longest)} longest gap
                </small>
                <ProgressBar
                  label={'Meeting load on ' + d.date}
                  role="meter"
                  value={(100 * d.meeting) / 480}
                  valueText={duration(d.meeting)}
                />
              </div>
              <div>
                <span>{d.log ? duration(d.log.actual) + ' focused' : 'Unlogged'}</span>
                <small>
                  {duration(d.planned)} planned{d.log ? ' · ' + d.log.interruptions + ' interruptions' : ''}
                </small>
              </div>
              <Button
                variant="pill"
                aria-label={(d.log ? 'Edit focus ' : 'Log focus ') + d.date}
                onClick={() =>
                  edit(
                    d.log ?? {
                      ...blank(d.date),
                      kind: 'focus',
                      planned: d.planned,
                      actual: NaN,
                      interruptions: 0,
                    },
                  )
                }
              >
                {d.log ? 'Edit' : 'Log focus'}
              </Button>
            </div>
          ))}
      </Panel>
      <small>
        Meeting load and gaps cover 9 am to 5 pm local time. Overlapping meetings count once. Busy timed
        events from the available calendar are included. Planned minutes start from scheduled tasks and can be
        corrected when you log the day. <Anchor href="#/calendar">Open calendar ↗</Anchor>
      </small>
    </div>
  )
}
