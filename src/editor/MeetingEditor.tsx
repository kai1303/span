import { useState } from 'react'
import type { RecordItem } from '../workspace'
import { dateKey, parseDay, moveDay } from '../design-system/dates'
import type { Removal } from '../design-system/DraftDialog'
import { draftChanged } from '../design-system/draftChanges'
import { MeetingPreparation } from '../design-system/MeetingTools'
import { MeetingComposer } from '../design-system/MeetingComposer'
import type { CalendarEntry } from '../design-system/EventDetailPanel'
import {
  durationUntil,
  initialMeeting,
  meetingPlan,
  validMeetingLink,
} from '../domains/workspace/meetingPlan'
import { localEntries } from '../domains/workspace/eventModel'
import { meetingHistory } from '../domains/people/domain'
import { meetingBody, readAgenda } from '../domains/people/meetingNotes'
import { useCalendarEvents } from '../domains/workspace/calendarClient'
import { Notes } from './Notes'
import { ProjectLink } from './Links'
import { Workflow } from './Timing'

type Props = {
  initial: RecordItem
  items: RecordItem[]
  now: Date
  save: (item: RecordItem) => Promise<void>
  close: () => void
  removal?: Removal
}
export function CalendarMeetingEditor(props: Props) {
  const { events, warning, loading } = useCalendarEvents(dateKey(props.now))
  return <MeetingEditor {...props} events={[...events.values()]} warning={warning} loading={loading} />
}

export function MeetingEditor({
  initial,
  items,
  now,
  close,
  save,
  removal,
  events = [],
  warning,
  loading,
}: Props & { events?: CalendarEntry[]; warning?: string; loading?: boolean }) {
  const [baseline] = useState(() => initialMeeting(initial, now))
  const [item, set] = useState<RecordItem>(baseline)
  const update = (patch: Partial<RecordItem>) => set((current) => ({ ...current, ...patch }))
  const props = { item, items, update }
  const [pending, type] = useState('')
  const { topics, notes } = readAgenda(item.body)
  const plan = meetingPlan(item, [...localEntries(items), ...events], now)
  const prev = meetingHistory(item, items, now)
  const history = prev && {
    date: parseDay(prev.meeting.start).toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    }),
    notes: readAgenda(prev.meeting.body).notes,
    tasks: prev.followUps.map((t) => t.title),
  }
  const today = dateKey(now)
  const outside = item.start < moveDay(today, -90) || item.start > moveDay(today, 90)
  return (
    <MeetingComposer
      {...{ item, update, removal, close, plan, loading, history }}
      warning={warning || (outside ? 'Outside the synced Google Calendar range.' : undefined)}
      dirty={!!pending.trim() || draftChanged(baseline, item)}
      linkInvalid={!validMeetingLink(item.joinUrl)}
      changeEnd={(end) => update({ minutes: durationUntil(item.start, item.time!, end) })}
      contacts={items.filter((p) => p.kind === 'person' || p.kind === 'stakeholder')}
      project={<ProjectLink {...props} />}
      status={removal ? <Workflow {...props} /> : undefined}
      agenda={
        <>
          <MeetingPreparation
            topics={topics}
            draft={{ value: pending, set: type }}
            change={(list) => update({ body: meetingBody(list, notes) })}
          />
          <Notes
            label="Private notes"
            placeholder="Preparation notes, decisions and next steps…"
            item={item}
            items={items}
            onChange={(body) => update({ body })}
          />
        </>
      }
      save={() =>
        save({
          ...item,
          title: item.title.trim(),
          location: item.location?.trim() || undefined,
          joinUrl: item.joinUrl?.trim() ? new URL(item.joinUrl.trim()).href : undefined,
          body: pending.trim()
            ? meetingBody([...topics, { title: pending.trim(), done: false }], notes)
            : item.body,
        })
      }
    />
  )
}
