import { TwoToneIcon } from './TwoToneIcon'
import { workspaceGlyphs } from './workspaceGlyphs'
import { Button, Tooltip } from './primitives'
import type { MotionProps } from 'motion/react'
import { useRef, type KeyboardEvent } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { calendarDays, dateKey, moveDay, moveMonth, parseDay } from './dates'
import './library.css'

export type CalendarEvent = {
  id: string
  date: string
  title: string
  time?: string
  joinUrl?: string
  detail?: string
  away?: boolean
  tone?: 'violet' | 'mint' | 'amber'
}
export type CalendarProps = {
  value: string
  onChange: (key: string) => void
  eventProps?: (
    id: string,
  ) => Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, keyof MotionProps | 'title'>
  events?: CalendarEvent[]
  onEvent?: (event: CalendarEvent) => void
  today?: string
  weekStartsOn?: 0 | 1
  showAgenda?: boolean
}
const format = (date: string, opts: Intl.DateTimeFormatOptions) =>
  parseDay(date).toLocaleDateString('en-US', opts)
export function Calendar({
  value,
  onChange,
  events = [],
  eventProps,
  onEvent,
  today = dateKey(new Date()),
  weekStartsOn = 1,
  showAgenda = true,
}: CalendarProps) {
  const root = useRef<HTMLDivElement>(null)
  const days = calendarDays(value, weekStartsOn)
  const byDay = new Map<string, CalendarEvent[]>()
  for (const event of events) {
    const group = byDay.get(event.date) ?? []
    group.push(event)
    byDay.set(event.date, group)
  }
  const selected = (byDay.get(value) || []).sort((a, b) => (a.time || '').localeCompare(b.time || ''))
  function keys(e: KeyboardEvent<HTMLButtonElement>, key: string, index: number) {
    const offsets: Record<string, number> = {
      ArrowLeft: -1,
      ArrowRight: 1,
      ArrowUp: -7,
      ArrowDown: 7,
      Home: -(index % 7),
      End: 6 - (index % 7),
    }
    const to =
      e.key === 'PageUp'
        ? moveMonth(key, -1)
        : e.key === 'PageDown'
          ? moveMonth(key, 1)
          : e.key in offsets
            ? moveDay(key, offsets[e.key])
            : ''
    if (!to) return
    e.preventDefault()
    onChange(to)
    requestAnimationFrame(() =>
      root.current?.querySelector<HTMLButtonElement>('[data-date="' + to + '"]')?.focus(),
    )
  }
  return (
    <div ref={root} className={'ws-calendar' + (showAgenda ? ' with-agenda' : '')}>
      <div className="ws-month">
        <div className="ws-row month-bar">
          <strong aria-live="polite">{format(value, { month: 'long', year: 'numeric' })}</strong>
          <Button type="button" className="ws-compact" onClick={() => onChange(today)}>
            Today
          </Button>
          <Button
            type="button"
            className="ws-arrow"
            aria-label="Previous month"
            onClick={() => onChange(moveMonth(value, -1))}
          >
            <ChevronLeft />
          </Button>
          <Button
            type="button"
            className="ws-arrow"
            aria-label="Next month"
            onClick={() => onChange(moveMonth(value, 1))}
          >
            <ChevronRight />
          </Button>
        </div>
        <div className="ws-days" role="group" aria-label="Choose a day">
          {days.slice(0, 7).map((d) => (
            <span key={d}>{format(d, { weekday: 'short' })}</span>
          ))}
          {days.map((day, i) => {
            const list = byDay.get(day) ?? []
            const title =
              format(day, { dateStyle: 'full' }) +
              ' · ' +
              list.length +
              (list.length === 1 ? ' event' : ' events') +
              list
                .filter((e) => e.away)
                .map((e) => ' · ' + e.title)
                .join('')
            return (
              <Tooltip
                type="button"
                key={day}
                data-date={day}
                data-outside={day.slice(0, 7) !== value.slice(0, 7)}
                aria-label={title}
                hint={title}
                aria-current={day === today ? 'date' : undefined}
                aria-pressed={day === value}
                tabIndex={day === value ? 0 : -1}
                onKeyDown={(e) => keys(e, day, i)}
                onClick={() => onChange(day)}
              >
                <span>{Number(day.slice(-2))}</span>
                <span className="ws-dots">
                  {list.slice(0, 3).map((e) => (
                    <i key={e.id} data-tone={e.tone} />
                  ))}
                </span>
              </Tooltip>
            )
          })}
        </div>
      </div>
      {showAgenda && (
        <div className="ws-agenda">
          <div className="ws-row agenda-head">
            <strong>{format(value, { weekday: 'long', month: 'short', day: 'numeric' })}</strong>
            <span>
              {selected.length} {selected.length === 1 ? 'event' : 'events'}
            </span>
          </div>
          {selected.length === 0 ? (
            <div className="ws-free">
              <TwoToneIcon {...workspaceGlyphs.calendar} size="auto" />
              No events scheduled
            </div>
          ) : (
            selected.map((event) => {
              const content = (
                <>
                  <span className="ws-time">{event.time || 'All day'}</span>
                  <span className="ws-event-name" data-tone={event.tone}>
                    <strong>{event.title}</strong>
                    {event.detail && <small>{event.detail}</small>}
                  </span>
                  {event.away ? (
                    <TwoToneIcon {...workspaceGlyphs.away} size="auto" />
                  ) : event.joinUrl ? (
                    <TwoToneIcon {...workspaceGlyphs.video} size="auto" />
                  ) : (
                    <TwoToneIcon {...workspaceGlyphs.time} size="auto" />
                  )}
                </>
              )
              return onEvent ? (
                <Button
                  type="button"
                  className="ws-event"
                  key={event.id}
                  {...eventProps?.(event.id)}
                  onClick={() => onEvent(event)}
                >
                  {content}
                </Button>
              ) : (
                <div key={event.id} className="ws-event">
                  {content}
                </div>
              )
            })
          )}
        </div>
      )}
    </div>
  )
}
