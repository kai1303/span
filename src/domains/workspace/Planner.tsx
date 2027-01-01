import { TwoToneIcon } from '../../design-system/TwoToneIcon'
import { workspaceGlyphs } from '../../design-system/workspaceGlyphs'
import { useReadingView, type ReadingView } from '../../readingView'
import { calendarDays } from '../../design-system/dates'
import { useState } from 'react'
import { motion } from 'motion/react'
import { CalendarDays, RefreshCw } from 'lucide-react'
import {
  Button,
  Panel,
  TooltipLink,
  Calendar,
  NextUpCalendar,
  WeekCalendar,
  AgendaList,
  useControlMotion,
  Switcher,
  type PlannerView,
  type CalendarEntry,
} from '../../design-system'
import type { SummaryProps } from '../contracts'
import type { RecordItem } from '../../workspace'
import { active } from './domain'
import { useCalendarEvents } from './calendarClient'
import { example } from './repository'
import { localEntries } from './eventModel'
import { DaysOffDialog } from '../people/DaysOff'
import { teamDaysOff } from './teamDaysOff'
import { MeetingPanel } from './MeetingPanel'
import './planner.css'

type Props = SummaryProps & { now: Date; save: (r: RecordItem) => Promise<void> }
type Mode = PlannerView | 'Today' | 'Month' | 'Agenda' | 'Week'
function CalendarScope({ view }: { view: ReadingView }) {
  useReadingView(view)
  return null
}

const tabs: Mode[] = ['Today', 'Week', 'Month', 'Agenda', 'Focus time']
const compact: Mode[] = ['Next up', 'Focus time', 'Month']
export function Planner({ now, items, today, open, edit, save, create, page }: Props) {
  const home = page === 'home'
  const [mode, show] = useState<Mode>(home ? 'Next up' : 'Today')
  const [day, pick] = useState(today)
  const [error, fail] = useState('')
  const { events, warning } = useCalendarEvents(today)
  // A reschedule during background sync must not unmount a draft.
  const [person, manage] = useState<RecordItem>()
  const [current, setCurrent] = useState<CalendarEntry>()
  const { reveal } = useControlMotion()
  function changeMode(next: Mode) {
    if (next === 'Today') pick(today)
    show(next)
  }
  // Keep the chosen opening when NextUpCalendar switches to its focus or conflict view.
  const surface = mode === 'Week' || mode === 'Month' || mode === 'Agenda' ? mode : 'workday'
  const activeMode = mode === 'Conflicts' ? (home ? 'Next up' : 'Today') : mode
  const index = new Map(items.map((i) => [i.id, i]))
  const all = [...localEntries(items), ...events.values()].map((e) => ({
    ...e,
    prepared: !!index.get(e.contextId ?? '')?.body.trim(),
  }))
  const absences = teamDaysOff(items, mode, day, today)
  const calendar = [...absences, ...all]
  const inspect = (id: string) => setCurrent(all.find((e) => e.id === id))
  const tasks = items.filter((r) => r.kind === 'issue' && active(r))
  const focus = all.find((e) => e.date === today && index.get(e.id)?.kind === 'issue')
  // The calendar also displays provider events. Only local records belong in chat.
  const reading = (entries: CalendarEntry[], filters: string[]) => (
    <CalendarScope
      view={{
        page,
        layout: mode,
        focus: current && !current.readOnly ? index.get(current.id) : undefined,
        rows: current?.readOnly
          ? []
          : entries.flatMap((e) => (e.readOnly || e.away ? [] : (index.get(e.id) ?? []))),
        filters: [...filters, 'Local calendar records'],
      }}
    />
  )
  const dates = mode === 'Month' ? calendarDays(day) : [today]
  const find = (id: string) => index.get(id)!
  function select(id: string) {
    const absence = absences.find((e) => e.id === id)
    if (absence) return manage(index.get(absence.personId))
    const item = index.get(id)
    if (item?.kind === 'issue') open(item)
    else inspect(id)
  }
  async function update(id: string, patch: Partial<RecordItem>) {
    fail('')
    try {
      await save({ ...find(id), ...patch })
    } catch (e) {
      fail((e as Error).message)
    }
  }
  const extra = all.filter(
    (e) =>
      e.date === today &&
      (e.busy === false ||
        e.time >= '17:00' ||
        +new Date(e.date + 'T' + e.time) + e.durationMinutes * 60000 <=
          Math.max(+new Date(today + 'T09:00'), home ? 0 : +now)),
  )
  return (
    <Panel className="em-plan" data-calendar={!home}>
      <div className="line em-plan-head">
        <Switcher
          fit
          label="Calendar view"
          options={home ? compact : tabs}
          value={activeMode}
          onChange={changeMode}
          onReselect={changeMode}
        />
        {!home && !example && (
          <TooltipLink
            className="quiet end"
            href="#/integrations"
            hint="Manage calendar sync"
            aria-label="Manage calendar sync"
          >
            <RefreshCw /> Google Calendar
          </TooltipLink>
        )}
        {home && (
          <Button
            variant="quiet"
            className="end"
            onClick={() => create('meeting', { start: mode === 'Month' ? day : today })}
          >
            + Meeting
          </Button>
        )}
      </div>
      {warning && <p role="status">{warning}</p>}
      {error && <p role="alert">{error}</p>}
      {person && <DaysOffDialog {...{ person, today, save }} close={() => manage(undefined)} />}
      {current && (
        <MeetingPanel
          key={current.id}
          event={current}
          events={all}
          {...{ items, save, open, edit, inspect }}
          close={() => inspect('')}
        />
      )}
      {(!home || current) &&
        mode !== 'Week' &&
        mode !== 'Agenda' &&
        reading(
          all.filter((e) => dates.includes(e.date)),
          mode === 'Month' ? [day.slice(0, 7), 'Selected day: ' + day] : [today],
        )}
      <motion.div key={surface} {...reveal}>
        {mode === 'Week' ? (
          <WeekCalendar events={calendar} {...{ now, today, day, pick }} open={select}>
            {reading}
          </WeekCalendar>
        ) : mode === 'Agenda' ? (
          <AgendaList events={calendar} today={today} now={now} open={select}>
            {reading}
          </AgendaList>
        ) : mode === 'Month' ? (
          <>
            <Calendar
              value={day}
              today={today}
              onChange={pick}
              events={calendar.map((e) => ({ ...e, time: e.allDay ? undefined : e.time }))}
              onEvent={(e) => select(e.id)}
            />
            {!home && (
              <Button
                variant="quiet"
                className="ec-add-day"
                onClick={() => create('meeting', { start: day })}
              >
                <CalendarDays />
                Add meeting on {day.slice(5)}
              </Button>
            )}
          </>
        ) : (
          <>
            {absences.length > 0 && (
              <div className="line em-days-off">
                <small className="line">
                  <TwoToneIcon {...workspaceGlyphs.away} size="auto" /> Off today
                </small>
                {absences.map((entry) => (
                  <Button key={entry.id} variant="pill" onClick={() => select(entry.id)}>
                    {find(entry.personId).title}
                  </Button>
                ))}
              </div>
            )}
            <NextUpCalendar
              now={now}
              view={mode === 'Today' ? 'Next up' : mode}
              onView={(v) => show(!home && v === 'Next up' ? 'Today' : v)}
              meetings={all.filter((e) => index.get(e.id)?.kind !== 'issue' && e.busy !== false)}
              focus={focus}
              tasks={tasks
                .filter((t) => !t.focusDate || t.focusDate <= today)
                .map((t) => ({ id: t.id, title: t.title, durationMinutes: t.minutes ?? 30 }))}
              onFocus={(f) => {
                if (f) void update(f.id, { focusDate: today, focusTime: f.time })
                else if (focus) void update(focus.id, { focusDate: undefined, focusTime: undefined })
              }}
              onMove={(id, time) => {
                if (index.has(id)) void update(id, { time })
              }}
              onSelect={(m) => select(m.id)}
            />
            {mode === 'Today' && !all.some((e) => e.date === today) && all.some((e) => e.date > today) && (
              <AgendaList events={all} today={today} open={select} dayOnly />
            )}
            {(mode === 'Today' || (home && mode === 'Next up')) && extra.length > 0 && (
              <AgendaList events={extra} today={today} open={select} dayOnly />
            )}
          </>
        )}
      </motion.div>
    </Panel>
  )
}
