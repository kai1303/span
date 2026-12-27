import { useState } from 'react'
import { CalendarDays } from 'lucide-react'
import { draftItem, type RecordItem } from './workspace'
import { MeetingEditor } from './editor/MeetingEditor'
import {
  Panel,
  Button,
  Switcher,
  Select,
  Input,
  AgendaList,
  WeekCalendar,
  EventDetailPanel,
  ActionItemList,
  MeetingPreparation,
  MeetingNotes,
  MeetingHistory,
  type CalendarEntry,
} from './design-system'
import { moveDay } from './design-system/dates'
import { sampleMeetings, today, exampleTime } from './galleryData'

const previous: CalendarEntry = {
  id: 'previous',
  title: 'Engineering sync',
  date: moveDay(today, -7),
  time: '09:00',
  durationMinutes: 30,
}
const entry: CalendarEntry = {
  ...previous,
  id: 'demo',
  time: '10:00',
  durationMinutes: 45,
  date: today,
  calendar: 'Engineering',
  readOnly: true,
  detail: 'Google Calendar',

  description: 'Review the pilot results, unblock the rollout and agree on the next release.',
  organizer: 'Maya Chen',
  location: 'Room 4',
  participants: [
    { name: 'Maya Chen', response: 'accepted' },
    { name: 'Leo Tran', response: 'tentative' },
    { name: 'Aria Park', self: true, response: 'accepted' },
  ],
  joinUrl: 'https://meet.google.com/',
}
const events = [entry, ...sampleMeetings]
export function CalendarExamples() {
  const [selected, show] = useState<CalendarEntry>()
  const [repeat, setRepeat] = useState('Every week')
  const [editing, edit] = useState<string>()
  const [week, toggle] = useState(false)
  const [day, pick] = useState(today)
  const [topics, change] = useState([{ title: 'Check rollout metrics', done: false }])
  const [tasks, set] = useState([{ title: 'Share release timeline', done: false, id: 'demo-task' }])
  const task = tasks.find((t) => t.id === editing)
  const [notes, write] = useState('')
  const open = (id: string) => show(events.find((e) => e.id === id))
  return (
    <Panel id="event-details">
      <div className="line lib-head">
        <CalendarDays />
        <h2>Event details</h2>
        <Switcher
          fit
          className="end"
          label="Event view"
          options={['Agenda', 'Week']}
          value={week ? 'Week' : 'Agenda'}
          onChange={(name) => toggle(name === 'Week')}
        />
        <Button variant="pill" onClick={() => show(entry)}>
          Preview event
        </Button>
      </div>
      {week ? (
        <WeekCalendar {...{ day, pick, today, events, open }} now={exampleTime} />
      ) : (
        <AgendaList {...{ events, today, open }} dayOnly />
      )}
      {selected && (
        <EventDetailPanel
          event={
            selected.id === 'demo'
              ? { ...selected, recurrence: repeat === 'Never' ? undefined : repeat }
              : selected
          }
          onClose={() => {
            show(undefined)
            edit(undefined)
          }}
          footer={<small>Sample only · Changes reset on reload</small>}
        >
          {selected.id === 'demo' && (
            <>
              <div className="line">
                <small>Repeat schedule</small>
                <Select
                  label="Repeat schedule"
                  value={repeat}
                  options={['Never', 'Every week', 'Every month'].map((value) => ({ value, label: value }))}
                  onChange={setRepeat}
                />
              </div>
              <MeetingPreparation {...{ topics, change }} />
              <MeetingNotes value={notes} onChange={write} templates={[]} mentions={[]} />
              <ActionItemList
                rows={tasks}
                add={(title) => set([...tasks, { title, done: false, id: crypto.randomUUID() }])}
                open={edit}
                toggle={(id) => set(tasks.map((r) => (r.id === id ? { ...r, done: !r.done } : r)))}
              />
              {task && (
                <form
                  className="line"
                  onSubmit={(e) => {
                    e.preventDefault()
                    const title = String(new FormData(e.currentTarget).get('title')).trim()
                    if (!title) return
                    set(tasks.map((r) => (r === task ? { ...r, title } : r)))
                    edit(undefined)
                  }}
                >
                  <Input
                    key={task.id}
                    name="title"
                    aria-label="Follow-up title"
                    required
                    autoFocus
                    defaultValue={task.title}
                  />
                  <Button type="submit">Save</Button>
                  <Button variant="quiet" onClick={() => edit(undefined)}>
                    Cancel
                  </Button>
                </form>
              )}
              <MeetingHistory events={[previous]} open={() => show(previous)} />
            </>
          )}
        </EventDetailPanel>
      )}
    </Panel>
  )
}

export function MeetingComposerExample() {
  const [initial, show] = useState<RecordItem>()
  const [saved, save] = useState<RecordItem>()
  const fixture = (kind: RecordItem['kind'], id: string, title: string) => ({ ...draftItem(kind), id, title })
  const items: RecordItem[] = [
    fixture('person', 'maya', 'Maya Chen'),
    fixture('person', 'leo', 'Leo Tran'),
    fixture('project', 'pilot', 'Platform rollout'),
    {
      ...fixture('meeting', 'previous', '1:1 with Maya'),
      start: moveDay(today, -7),
      time: '11:00',
      minutes: 30,
      people: ['maya'],
      category: '1:1',
      status: 'Completed',
      body: 'Plan a smaller rollout for the pilot.',
    },
    { ...fixture('issue', 'next', 'Share the launch checklist'), sourceId: 'previous' },
  ]
  function launch(one: boolean) {
    show({
      ...draftItem('meeting'),
      status: 'Planned',
      category: one ? '1:1' : 'Meeting',
      people: one ? ['maya'] : [],
      time: one ? '14:00' : '10:00',
    })
  }
  return (
    <Panel id="meeting-composer">
      <div className="line lib-head">
        <CalendarDays />
        <h2>Meeting composer</h2>
        <Button className="end" variant="pill" onClick={() => launch(true)}>
          Try 1:1
        </Button>
        <Button variant="primary" onClick={() => launch(false)}>
          New meeting
        </Button>
      </div>
      <small role="status">
        {saved
          ? saved.title +
            ' · ' +
            saved.start +
            ' · ' +
            saved.time +
            ' · ' +
            saved.minutes +
            ' min · Sample only'
          : 'Preview conflicts, available times and past 1:1 notes. Changes stay in this example.'}
      </small>
      {initial && (
        <MeetingEditor
          initial={initial}
          items={items}
          now={exampleTime}
          events={sampleMeetings}
          close={() => show(undefined)}
          save={async (item) => save(item)}
        />
      )}
    </Panel>
  )
}
