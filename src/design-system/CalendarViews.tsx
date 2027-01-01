import { TwoToneIcon } from './TwoToneIcon'
import { workspaceGlyphs } from './workspaceGlyphs'
import { useState, type CSSProperties, type ReactNode } from 'react'
import { ChevronLeft, ChevronRight, Search } from 'lucide-react'
import { motion } from 'motion/react'
import { Button, Input, Select, Tooltip } from './primitives'
import { useControlMotion } from './motion'
import { EventTimeRange, type CalendarEntry } from './EventDetailPanel'
import { ordered, placeEvents } from './calendarLayout'
import { useWeekNavigation } from './useWeekNavigation'
import { parseDay } from './dates'
import './calendar-views.css'
const dateLabel = (date: string) =>
  parseDay(date).toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' })
type Props = {
  events: CalendarEntry[]
  today: string
  open: (id: string) => void
  children?: (visible: CalendarEntry[], filters: string[]) => ReactNode
}
type CardProps = { event: CalendarEntry; open: Props['open']; compact?: boolean; style?: CSSProperties }
export function EventCard({ event, open, compact, style }: CardProps) {
  const { interactive } = useControlMotion()
  return (
    <Tooltip
      {...interactive}
      className={compact ? 'ec-block' : 'line ec-row'}
      style={style}
      onClick={() => open(event.id)}
      hint={event.title}
      data-short={compact && !event.allDay && event.durationMinutes < 30}
      data-free={event.busy === false}
      data-source={
        event.away ? 'away' : event.readOnly ? 'google' : event.detail === 'Focus time' ? 'focus' : 'local'
      }
    >
      {compact ? (
        <>
          <strong className={event.durationMinutes >= 45 && !event.allDay ? 'ec-wrap' : 'clip'}>
            {event.title}
          </strong>
          {!event.allDay && event.durationMinutes >= 30 && <EventTimeRange event={event} />}
        </>
      ) : (
        <>
          <EventTimeRange event={event} />
          <span className="ec-mark" />
          <span className="ec-copy">
            <strong className="clip">{event.title}</strong>
            <small className="clip">
              {event.detail}
              {event.busy === false && !event.away ? ' · Free' : ''}
              {event.location ? ' · ' + event.location : ''}
            </small>
          </span>
          {event.prepared && <TwoToneIcon {...workspaceGlyphs.tasks} size="auto" label="Meeting notes" />}
          {event.joinUrl && <TwoToneIcon {...workspaceGlyphs.video} size="auto" label="Video meeting" />}
          <ChevronRight />
        </>
      )}
    </Tooltip>
  )
}
export function AgendaList({
  events,
  today,
  open,
  dayOnly = false,
  children,
  now,
}: { dayOnly?: boolean; now?: Date } & Props) {
  const [query, search] = useState('')
  const [source, select] = useState('All sources')
  const [range, period] = useState('Upcoming')
  const filtered = events.filter((r) => {
    if (dayOnly) return r.date === today
    const past =
      r.date < today ||
      (r.date === today &&
        !r.allDay &&
        now !== undefined &&
        +new Date(r.date + 'T' + r.time) + r.durationMinutes * 60000 <= +now)
    if ((range === 'Upcoming' && past) || (range === 'Past' && !past)) return false
    if ((source === 'Google Calendar' && !r.readOnly) || (source === 'Span' && r.readOnly)) return false
    if (source === 'Days off' && !r.away) return false
    return [
      r.title,
      r.away ? r.detail : '',
      r.location,
      r.organizer,
      ...(r.participants ?? []).flatMap((a) => [a.name, a.email]),
    ]
      .join(' ')
      .toLowerCase()
      .includes(query.trim().toLowerCase())
  })
  const groups = new Map<string, CalendarEntry[]>()
  const upcoming =
    dayOnly && !filtered.length ? ordered(events.filter((r) => r.date > today)).slice(0, 3) : []
  for (const event of upcoming.length ? upcoming : ordered(filtered)) {
    const list = groups.get(event.date) ?? []
    list.push(event)
    groups.set(event.date, list)
  }
  const list = [...groups.entries()]
  if (!dayOnly && range === 'Past') list.reverse()
  const options = (values: string[]) => values.map((value) => ({ value, label: value }))
  return (
    <div className="ec-agenda">
      {children?.(
        list.flatMap(([, rows]) => rows),
        [range, source, ...(query.trim() ? ['Search applied'] : [])],
      )}
      {!dayOnly && (
        <div className="line ec-filters">
          <div className="line ec-search">
            <Search />
            <Input
              type="search"
              variant="plain"
              aria-label="Search calendar"
              placeholder="Search events or guests"
              value={query}
              onChange={(e) => search(e.target.value)}
            />
          </div>
          <Select
            label="Period"
            value={range}
            onChange={period}
            options={options(['Upcoming', 'Past', 'All dates'])}
          />
          <Select
            label="Calendar source"
            value={source}
            onChange={select}
            options={options(['All sources', 'Span', 'Google Calendar', 'Days off'])}
          />
        </div>
      )}
      {upcoming.length > 0 && <h3>Coming up</h3>}
      {list.map(([date, rows]) => (
        <div className="ec-group" key={date}>
          <h3 className="line">
            {date === today ? 'Today · ' : ''}
            {dateLabel(date)}
            <small className="end">
              {rows.length} {rows.length === 1 ? 'event' : 'events'}
            </small>
          </h3>
          {rows.map((event) => (
            <EventCard key={event.id} event={event} open={open} />
          ))}
        </div>
      ))}
      {!list.length && (
        <p className="ec-none">
          {dayOnly
            ? 'No events today.'
            : query || source !== 'All sources'
              ? 'No matching events.'
              : 'No events for this period.'}
        </p>
      )}
    </div>
  )
}
type WeekProps = Props & { day: string; pick: (day: string) => void; now: Date }
export function WeekCalendar({ events, today, day, pick, open, now, children }: WeekProps) {
  const { week, days, ref, gestures, turn, direction } = useWeekNavigation(day, pick)
  const { reduced, transition } = useControlMotion()
  const hourHeight = 94
  const weekday = (d: string) => parseDay(d).toLocaleDateString('en-US', { weekday: 'short' })
  const columns = days.map((d) => events.filter((e) => e.date === d))
  const blocks = columns.map(placeEvents)
  // Give double-booked days more space and keep headers and all-day cards aligned.
  const tracks = blocks
    .map((col) => {
      const lanes = Math.min(3, Math.max(1, ...col.map((b) => b.columns)))
      return 'minmax(104px, ' + lanes + 'fr)'
    })
    .join(' ')
  const start = Math.min(8, ...blocks.flat().map((b) => Math.floor(b.start / 60)))
  const stop = Math.max(18, ...blocks.flat().map((b) => Math.ceil(b.end / 60)))
  const hours = Array.from({ length: stop - start }, (_, i) => i + start)
  const clock = now.getHours() * 60 + now.getMinutes()
  const top = (m: number) => (m / 60 - start) * hourHeight
  const fmt = (d: string) => parseDay(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
  const allDay = columns.some((col) => col.some((e) => e.allDay))
  return (
    <div
      className="ec-week"
      ref={ref}
      {...gestures}
      tabIndex={0}
      role="region"
      aria-label="Weekly calendar. Swipe or use the left and right arrow keys to change weeks."
    >
      {children?.(columns.flatMap(ordered), [days[0] + ' – ' + days.at(-1)])}
      <div className="line ec-range">
        <TwoToneIcon {...workspaceGlyphs.calendar} size="auto" />
        <strong aria-live="polite" aria-atomic="true">
          {fmt(week[0])} – {fmt(week[6])}, {week[6].slice(0, 4)}
        </strong>
        <Button variant="pill" className="end" onClick={() => pick(today)}>
          This week
        </Button>
        <Button variant="quiet" aria-label="Previous week" onClick={() => turn(-1)}>
          <ChevronLeft />
        </Button>
        <Button variant="quiet" aria-label="Next week" onClick={() => turn(1)}>
          <ChevronRight />
        </Button>
      </div>
      {days.length < 7 && (
        <div className="ec-picker" role="group" aria-label="Day of week">
          {week.map((d, i) => {
            const count = events.filter((e) => e.date === d).length
            return (
              <Button
                key={i}
                aria-label={dateLabel(d) + ', ' + count + (count === 1 ? ' event' : ' events')}
                aria-pressed={d === day}
                aria-current={d === today ? 'date' : undefined}
                data-events={count > 0}
                onClick={() => pick(d)}
              >
                {weekday(d)}
                <strong>{Number(d.slice(-2))}</strong>
              </Button>
            )
          })}
        </div>
      )}
      <div className="ec-scroll" data-picker={days.length < 7}>
        <motion.div
          key={week[0]}
          initial={reduced ? false : { opacity: 0.6, x: direction * 40 }}
          animate={{ opacity: 1, x: 0 }}
          transition={transition}
          className="ec-grid"
          style={{ '--ec-columns': tracks, '--ec-hour': hourHeight + 'px' } as CSSProperties}
        >
          {days.length > 1 && (
            <div className="ec-week-head">
              <span />
              {days.map((d) => (
                <div key={d} data-now={d === today}>
                  {weekday(d)} <strong>{Number(d.slice(-2))}</strong>
                </div>
              ))}
            </div>
          )}
          {allDay && (
            <div className="ec-all">
              <small>All day</small>
              {columns.map((col, i) => (
                <div key={days[i]}>
                  {col
                    .filter((e) => e.allDay)
                    .map((e) => (
                      <EventCard compact event={e} open={open} key={e.id} />
                    ))}
                </div>
              ))}
            </div>
          )}
          <div className="ec-week-body">
            <div>
              {hours.map((h) => (
                <div key={h} className="ec-hour">
                  {String(h).padStart(2, '0')}:00
                </div>
              ))}
            </div>
            {blocks.map((col, i) => (
              <div key={days[i]} className="ec-column" data-now={days[i] === today}>
                {col.map(({ event, start, end, lane, columns }) => (
                  <EventCard
                    key={event.id}
                    event={event}
                    compact
                    open={open}
                    style={{
                      top: top(start) + 1,
                      left: 'calc(' + (100 * lane) / columns + '% + 1px)',
                      width: 'calc(' + 100 / columns + '% - 3px)',
                      height: Math.max(20, top(end) - top(start) - 3),
                    }}
                  />
                ))}
                {days[i] === today && clock >= start * 60 && clock < stop * 60 && (
                  <div className="ec-now" style={{ top: top(clock) }} />
                )}
              </div>
            ))}
          </div>
        </motion.div>
      </div>
    </div>
  )
}
