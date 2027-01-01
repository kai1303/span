import { TwoToneIcon } from '../TwoToneIcon'
import { workspaceGlyphs } from '../workspaceGlyphs'
import { Button, Tooltip, Checkbox, Anchor, Field, ProgressBar } from '../primitives'
import { useEffect, useState } from 'react'
import { ChevronRight, Video } from 'lucide-react'
import { Metrics, type Metric } from '../Metrics'
import { capacity, clock, currentOrNext, dayPlan, duration, type Meeting } from './schedule'
import './home.css'

export function MetricTile({ metric, comparisonLabel }: { metric: Metric; comparisonLabel?: string }) {
  return (
    <div className="hm-tile">
      <Metrics items={[metric]} comparisonLabel={comparisonLabel} />
    </div>
  )
}

function useClock(override?: Date) {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    if (override) return
    setNow(new Date())
    const timer = setInterval(() => setNow(new Date()), 15000)
    return () => clearInterval(timer)
  }, [override])
  return override ?? now
}

type ScheduleProps = { meetings: Meeting[]; now?: Date }
type Inspect = { onSelect?: (meeting: Meeting) => void }

export function DailyTimeline({
  meetings,
  date,
  from,
  to,
  now,
  onSelect,
}: ScheduleProps &
  Inspect & {
    date: string
    from?: string
    to?: string
  }) {
  const time = useClock(now).getTime()
  const plan = dayPlan(meetings, date, from, to)
  if (!plan) return <small>Choose a valid working day and time range</small>
  const { start, end, blocks, rows, freeMinutes, busyMinutes } = plan
  const offset = (t: number) => ((t - start) / (end - start)) * 100 + '%'
  return (
    <div className="hm-timeline">
      <div className="hm-line">
        <strong>
          {blocks.length} {blocks.length === 1 ? 'meeting' : 'meetings'}
        </strong>
        <small>
          {duration(busyMinutes)} booked · {duration(freeMinutes)} free
        </small>
      </div>
      <div className="hm-track" style={{ height: rows * 34 }}>
        {Array.from({ length: 7 }, (_, i) => (
          <i key={i} style={{ left: (i + 1) * 12.5 + '%' }} />
        ))}
        {blocks.map(({ meeting, offsetPercent, widthPercent, lane, start, end }) => {
          const label = clock(start) + ' – ' + clock(end) + ' · ' + meeting.title
          const position = {
            left: offsetPercent + '%',
            width: widthPercent + '%',
            top: lane * 34 + 3,
          }
          const props = {
            className: 'hm-slot',
            style: position,
            'data-tone': meeting.tone,
            'aria-label': label,
          }
          const content = (
            <>
              <TwoToneIcon {...workspaceGlyphs.video} size="auto" />
              <span>{meeting.title}</span>
            </>
          )
          return onSelect ? (
            <Tooltip key={meeting.id} hint={label} {...props} onClick={() => onSelect(meeting)}>
              {content}
            </Tooltip>
          ) : (
            <span key={meeting.id} title={label} {...props}>
              {content}
            </span>
          )
        })}
        {time >= start && time < end && <b style={{ left: offset(time) }} title={'Now · ' + clock(time)} />}
      </div>
      <div className="hm-line hm-ticks">
        {Array.from({ length: 5 }, (_, i) => (
          <span key={i}>{clock(start + ((end - start) * i) / 4)}</span>
        ))}
      </div>
    </div>
  )
}

export function UpcomingMeeting({ meetings, now }: ScheduleProps) {
  const item = currentOrNext(meetings, useClock(now))
  if (!item) return <div className="hm-empty">No upcoming meetings</div>
  const { meeting, status, end } = item
  return (
    <div key={meeting.id} className="hm-next" data-tone={meeting.tone}>
      <div className="hm-line">
        <strong>{meeting.title}</strong>
        <span>{status}</span>
      </div>
      <small>
        {meeting.time} – {clock(end)} · {duration(meeting.durationMinutes)}
      </small>
      <div className="hm-actions">
        {meeting.joinUrl && /^https?:\/\//i.test(meeting.joinUrl) && (
          <Anchor className="pill primary" href={meeting.joinUrl} target="_blank" rel="noopener noreferrer">
            <Video />
            Join
          </Anchor>
        )}
        {meeting.preparation && (
          <details>
            <summary className="pill">
              Prepare <ChevronRight />
            </summary>
            <p>{meeting.preparation}</p>
          </details>
        )}
      </div>
    </div>
  )
}

export function CapacityBar({
  plannedMinutes,
  availableMinutes,
}: {
  plannedMinutes: number
  availableMinutes: number
}) {
  const { used, limit, percent, remaining } = capacity(plannedMinutes, availableMinutes)
  const fill = Math.min(percent ?? (used ? 100 : 0), 100)
  const text = duration(used) + ' planned of ' + duration(limit)
  return (
    <div className="hm-capacity" data-over={remaining < 0}>
      <div className="hm-line">
        <strong>{text}</strong>
        <span>{percent === null ? '—' : percent + '%'}</span>
      </div>
      <ProgressBar
        className="hm-meter"
        role="meter"
        label="Capacity used"
        value={fill}
        valueText={text}
        color="var(--tone)"
      />
      <small>
        {remaining === 0
          ? limit
            ? 'Fully booked'
            : 'No capacity scheduled'
          : duration(Math.abs(remaining)) + (remaining < 0 ? ' over capacity' : ' remaining')}
      </small>
    </div>
  )
}

export function AgendaRow({ meeting, onSelect }: { meeting: Meeting } & Inspect) {
  const content = (
    <>
      <time dateTime={meeting.date + 'T' + meeting.time}>{meeting.time}</time>
      <span data-tone={meeting.tone}>
        <strong>{meeting.title}</strong>
        {meeting.detail && <small>{meeting.detail}</small>}
      </span>
      <small>{duration(meeting.durationMinutes)}</small>
      {onSelect && <ChevronRight />}
    </>
  )
  return onSelect ? (
    <Button type="button" className="hm-agenda" onClick={() => onSelect(meeting)}>
      {content}
    </Button>
  ) : (
    <div className="hm-agenda">{content}</div>
  )
}

export type AttentionItem = {
  id: string
  title: string
  due: string
  urgent?: boolean
  done?: boolean
}
export function AttentionList({
  items,
  onChange,
}: {
  items: AttentionItem[]
  onChange: (id: string, done: boolean) => void
}) {
  if (!items.length) return <div className="hm-empty">Nothing needs attention</div>
  return (
    <div className="hm-list">
      {items.map((item) => (
        <Field key={item.id} data-urgent={item.urgent} data-done={!!item.done}>
          <Checkbox
            appearance="task"
            checked={!!item.done}
            onChange={(e) => onChange(item.id, e.currentTarget.checked)}
          />

          <strong>{item.title}</strong>
          <small>{item.due}</small>
        </Field>
      ))}
    </div>
  )
}
