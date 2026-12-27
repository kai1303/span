import type { CalendarProps } from '../Calendar'
import { useState } from 'react'
import { ChevronDown, TriangleAlert } from 'lucide-react'
import { Button, Tooltip } from '../primitives'
import { clock, duration, type Meeting } from './schedule'
import { upcomingBlocks, type DayBlock } from './planner'
import './agenda.css'

type Props = {
  blocks: DayBlock[]
  now: Date
  focus?: Meeting
  eventProps?: CalendarProps['eventProps']
  onSelect?: (meeting: Meeting) => void
  resolving: boolean
  onConflict: () => void
}

const previewSize = 3

export function Agenda({ blocks, now, focus, onSelect, eventProps, resolving, onConflict }: Props) {
  const [expanded, expand] = useState(false)
  const upcoming = upcomingBlocks(blocks, now)
  const visible = resolving
    ? blocks.map((block) => ({ block, status: undefined }))
    : expanded
      ? upcoming
      : upcoming.slice(0, previewSize)
  return (
    <div className="nu-agenda">
      <div className="line nu-agenda-head">
        <h2>{resolving ? 'Conflicting meetings' : 'Agenda'}</h2>
        {!resolving && upcoming.length > previewSize && (
          <Button className="end" aria-expanded={expanded} onClick={() => expand(!expanded)}>
            {expanded ? 'Show less' : 'Show all ' + upcoming.length}
            <ChevronDown aria-hidden />
          </Button>
        )}
      </div>
      {visible.length ? (
        <ol data-record-group>
          {visible.map(({ block, status }) => {
            const { meeting, end, lane } = block
            const warning = !resolving && lane > 0
            const tone = meeting === focus ? 'focus' : lane > 0 ? 'conflict' : meeting.tone
            const content = (
              <>
                <span className="nu-range">
                  <time dateTime={meeting.date + 'T' + meeting.time}>{meeting.time}</time>
                  {' – '}
                  <time>{clock(end)}</time>
                </span>
                <span className="nu-title">{meeting.title}</span>
                {!warning && (
                  <small data-status={!!status}>{status ?? duration(meeting.durationMinutes)}</small>
                )}
              </>
            )
            return (
              <li key={meeting.id} data-tone={tone}>
                {onSelect ? (
                  <Tooltip
                    {...eventProps?.(meeting.id)}
                    className="nu-event"
                    hint={meeting.detail}
                    onClick={() => onSelect(meeting)}
                  >
                    {content}
                  </Tooltip>
                ) : (
                  <div className="nu-event">{content}</div>
                )}
                {warning && (
                  <Button className="nu-clash" onClick={onConflict} aria-label={'Conflict: ' + meeting.title}>
                    <TriangleAlert aria-hidden /> Conflict
                  </Button>
                )}
              </li>
            )
          })}
        </ol>
      ) : (
        <p>No more events today</p>
      )}
    </div>
  )
}
