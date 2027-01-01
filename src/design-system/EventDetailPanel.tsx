import { TwoToneIcon } from './TwoToneIcon'
import { workspaceGlyphs } from './workspaceGlyphs'
import { useState, type ReactNode } from 'react'
import { motion } from 'motion/react'
import { ArrowUpRight, ChevronDown, Video, Check } from 'lucide-react'
import { Modal, Button, Anchor, Initials } from './primitives'
import { useControlMotion } from './motion'
import { clock, type Meeting } from './home/schedule'
import { moveDay, parseDay, dateKey } from './dates'
import './event-panel.css'

export type Participant = { name: string; email?: string; response?: string; self?: boolean }
export type CalendarEntry = Meeting & {
  allDay?: boolean
  busy?: boolean
  calendar?: string
  organizer?: string
  participants?: Participant[]
  location?: string
  description?: string
  recurrence?: string
  series?: string
  original?: string
  contextId?: string
  startsAt?: string
  endsAt?: string
  prepared?: boolean
}

const short = (date: string) =>
  parseDay(date).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })
export function EventTimeRange({ event, full = false }: { event: CalendarEntry; full?: boolean }) {
  if (event.allDay) {
    const first = full && event.startsAt ? event.startsAt : event.date
    const last = full && event.endsAt ? moveDay(event.endsAt, -1) : first
    return (
      <time dateTime={first}>
        {full ? short(first) + (last !== first ? ' – ' + short(last) : '') + ' · ' : ''}All day
      </time>
    )
  }
  const start = full && event.startsAt ? new Date(event.startsAt) : new Date(event.date + 'T' + event.time)
  const end = full && event.endsAt ? new Date(event.endsAt) : new Date(+start + event.durationMinutes * 60000)
  const a = dateKey(start),
    b = dateKey(end)
  return (
    <time dateTime={start.toISOString()}>
      {full && short(a) + ' · '}
      {clock(+start)} – {full && b !== a && short(b) + ' · '}
      {clock(+end)}
    </time>
  )
}
export function MeetingJoinButton({ url }: { url?: string }) {
  if (!url) return null
  const link = URL.parse(url)
  if (!link || link.protocol !== 'https:' || link.username || link.password) return null
  return (
    <Anchor className="pill primary ev-join" href={link.href} target="_blank" rel="noopener noreferrer">
      <Video />
      Join {link.hostname === 'meet.google.com' ? 'Google Meet' : link.hostname}
      <ArrowUpRight />
    </Anchor>
  )
}
export function RecurrenceLabel({ value }: { value?: string }) {
  return value ? (
    <div className="line ev-meta">
      <TwoToneIcon {...workspaceGlyphs.recurring} size="auto" />
      {value}
    </div>
  ) : null
}
const replies: Record<string, string> = {
  accepted: 'Accepted',
  tentative: 'Maybe',
  declined: 'Declined',
  needsAction: 'No reply',
}
export function AttendeeGroup({ people }: { people: Participant[] }) {
  const [open, toggle] = useState(false)
  const { reveal } = useControlMotion()
  if (!people.length) return null
  const mine = people.find((p) => p.self)?.response
  return (
    <div>
      <Button className="line ev-meta ev-guests" aria-expanded={open} onClick={() => toggle(!open)}>
        <TwoToneIcon {...workspaceGlyphs.team} size="auto" />
        <span>
          {people.length} {people.length === 1 ? 'guest' : 'guests'}
        </span>
        <span className="line ev-avatars">
          {people.slice(0, 5).map((p, i) => (
            <Initials name={p.name} key={i} />
          ))}
          {people.length > 5 && <small>+{people.length - 5}</small>}
        </span>
        <small className="end">{mine && replies[mine]}</small>
        <ChevronDown />
      </Button>
      {open && (
        <motion.div {...reveal} className="ev-roster">
          {people.map((p, i) => (
            <div className="line" key={i}>
              <Initials name={p.name} />
              <div className="ev-who">
                <span>
                  {p.name}
                  {p.self ? ' (you)' : ''}
                </span>
                {p.email && p.name !== p.email && <small>{p.email}</small>}
              </div>
              <small className="end">
                {p.response === 'accepted' && <Check />}
                {p.response && replies[p.response]}
              </small>
            </div>
          ))}
        </motion.div>
      )}
    </div>
  )
}
type Props = {
  event: CalendarEntry
  children: ReactNode
  onClose: () => void
  footer?: ReactNode
  busy?: boolean
  edit?: () => void
}
export function EventDetailPanel({ event, children, onClose, footer, busy, edit }: Props) {
  const source = event.original && URL.parse(event.original)
  const link =
    source &&
    source.protocol === 'https:' &&
    ['www.google.com', 'calendar.google.com'].includes(source.hostname)
      ? source.href
      : undefined
  return (
    <Modal
      size="event"
      title="Event details"
      onClose={onClose}
      busy={busy}
      footer={footer}
      headerAction={
        link ? (
          <Anchor className="quiet" href={link} target="_blank" rel="noreferrer">
            Open in Google Calendar <ArrowUpRight />
          </Anchor>
        ) : edit ? (
          <Button variant="pill" onClick={edit}>
            Edit meeting
          </Button>
        ) : undefined
      }
    >
      <div className="ev-detail">
        <div className="ev-heading">
          <h2>{event.title}</h2>
          <div className="line ev-meta">
            <TwoToneIcon {...workspaceGlyphs.time} size="auto" />
            <EventTimeRange event={event} full />
            {event.busy === false && <small>Free</small>}
          </div>
          <MeetingJoinButton url={event.joinUrl} />
        </div>
        <div className="ev-facts">
          <div className="line ev-meta">
            <TwoToneIcon {...workspaceGlyphs.calendar} size="auto" />
            <span>
              {event.readOnly ? 'Google Calendar' : 'Span'}
              {event.calendar ? ' · ' + event.calendar : event.detail ? ' · ' + event.detail : ''}
            </span>
            {event.readOnly && (
              <small className="end" title="Read only">
                <TwoToneIcon {...workspaceGlyphs.lock} size="auto" /> Read only
              </small>
            )}
          </div>
          {event.location && (
            <div className="line ev-meta">
              <TwoToneIcon {...workspaceGlyphs.location} size="auto" />
              <span>{event.location}</span>
            </div>
          )}
          <RecurrenceLabel value={event.recurrence} />
          {event.organizer && (
            <div className="line ev-meta">
              <TwoToneIcon {...workspaceGlyphs.person} size="auto" />
              <span>{event.organizer}</span>
              <small className="end">Organizer</small>
            </div>
          )}
          <AttendeeGroup people={event.participants ?? []} />
        </div>
        {event.description && (
          <div className="ev-section">
            <h3>Description</h3>
            <div className="ev-description">{event.description}</div>
          </div>
        )}
        {children}
      </div>
    </Modal>
  )
}
