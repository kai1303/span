import type { CalendarProps } from '../Calendar'
import { Agenda } from './Agenda'
import { Button } from '../primitives'
import { WorkdayTrack } from './WorkdayTrack'
import { useEffect, useState } from 'react'
import { motion, useReducedMotion } from 'motion/react'
import { dateKey } from '../dates'
import { clock, duration, type Meeting } from './schedule'
import { planWorkday, type FocusTask } from './planner'
import './home.css'
import './next-up.css'

export type PlannerView = 'Next up' | 'Focus time' | 'Conflicts'
export type NextUpProps = {
  now: Date
  meetings: Meeting[]
  tasks: FocusTask[]
  focus?: Meeting
  view: PlannerView
  onView: (view: PlannerView) => void
  onFocus: (focus?: Meeting) => void
  onMove: (id: string, time: string) => void
  eventProps?: CalendarProps['eventProps']
  onSelect?: (meeting: Meeting) => void
  onReset?: () => void
}

export function NextUpCalendar({
  now,
  meetings,
  tasks,
  focus,
  view,
  onView,
  onFocus,
  onMove,
  onSelect,
  eventProps,
  onReset,
}: NextUpProps) {
  const [selected, pick] = useState('')
  const [chosenEnd, chooseEnd] = useState<number>()
  const reduced = useReducedMotion()
  const plan = planWorkday(meetings, now, focus)
  const { blocks, conflicts, move, overlap } = plan
  const planning = view === 'Focus time'
  const choosing = planning && chosenEnd !== undefined
  const opening = choosing ? plan.gaps.find((gap) => gap.end === chosenEnd) : plan.opening
  useEffect(() => {
    if (!planning || focus) chooseEnd(undefined)
  }, [planning, focus])
  const available = tasks.filter((t) => t.durationMinutes > 0)
  const task =
    available.find((t) => t.id === selected) ??
    available.find((t) => t.durationMinutes <= (opening?.minutes ?? 0)) ??
    available[0]
  const span = (a: number, b: number) => clock(a) + ' – ' + clock(b)
  const booking =
    opening && task && opening.minutes >= task.durationMinutes
      ? { ...task, date: dateKey(now), time: clock(opening.start), detail: 'Focus time' }
      : undefined
  const resolving = view === 'Conflicts' && overlap > 0
  useEffect(() => {
    if (view === 'Conflicts' && overlap === 0) onView('Next up')
  }, [view, overlap, onView])
  const showOpening = opening && !resolving && !focus && !planning
  const target = move && span(move.target, move.target + move.meeting.durationMinutes * 60000)
  const focusLabel =
    focus &&
    focus.time +
      ' – ' +
      clock(new Date(focus.date + 'T' + focus.time).getTime() + focus.durationMinutes * 60000)
  return (
    <div className="nu pane">
      <WorkdayTrack
        {...{ plan, now, focus, eventProps, onSelect, resolving }}
        onReset={
          onReset &&
          (() => {
            pick('')
            chooseEnd(undefined)
            onReset()
          })
        }
        onConflict={() => onView(resolving ? 'Next up' : 'Conflicts')}
        shortestTask={
          !focus && available.length ? Math.min(...available.map((t) => t.durationMinutes)) : undefined
        }
        onPlan={(end) => {
          pick('')
          chooseEnd(end)
          onView('Focus time')
        }}
      />
      <motion.div
        className="nu-body"
        key={view}
        initial={reduced ? false : { opacity: 0.65 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.14 }}
      >
        <div className="nu-list">
          {planning ? (
            <>
              <h2>Issues</h2>
              {available.length ? (
                available.map((t) => (
                  <Button
                    key={t.id}
                    type="button"
                    className="nu-choice"
                    aria-pressed={(focus ?? task)?.id === t.id}
                    disabled={!!focus}
                    onClick={() => pick(t.id)}
                  >
                    {t.title}
                    <small className="end">{duration(t.durationMinutes)}</small>
                  </Button>
                ))
              ) : (
                <p>No issues to schedule</p>
              )}
            </>
          ) : (
            <Agenda
              blocks={resolving ? conflicts : blocks}
              now={now}
              focus={focus}
              eventProps={eventProps}
              onSelect={onSelect}
              resolving={resolving}
              onConflict={() => onView('Conflicts')}
            />
          )}
        </div>
        <div className={showOpening ? 'nu-opening' : 'nu-side'}>
          {showOpening ? (
            <>
              <h2>Longest opening</h2>
              <div className="line">
                <strong>{span(opening.start, opening.end)}</strong>
                <small>· {duration(opening.minutes)} free</small>
              </div>
              {available.length > 0 && (
                <Button variant="primary" onClick={() => onView('Focus time')}>
                  Plan focus time
                </Button>
              )}
            </>
          ) : resolving ? (
            move ? (
              <>
                <h2>Suggested change</h2>
                <strong>{target}</strong>
                <p>
                  Move {move.meeting.title} from {move.meeting.time}.
                </p>
                <Button
                  type="button"
                  variant="primary"
                  onClick={() => onMove(move.meeting.id, clock(move.target))}
                >
                  Move meeting
                </Button>
              </>
            ) : (
              <>
                <h2>No available move</h2>
                <p>
                  {conflicts.some((b) => b.meeting.readOnly)
                    ? 'Google events can only be moved in Calendar.'
                    : 'There is no free slot for these meetings.'}
                </p>
                <Button type="button" variant="pill" onClick={() => onView('Next up')}>
                  Back to next up
                </Button>
              </>
            )
          ) : focus ? (
            <>
              <h2>Focus time reserved</h2>
              <strong>{focusLabel}</strong>
              <p>{focus.title}</p>
              <Button type="button" variant="pill" onClick={() => onFocus()}>
                Remove block
              </Button>
            </>
          ) : planning && booking && opening ? (
            <>
              <h2>Suggested focus time</h2>
              <strong>{span(opening.start, opening.start + booking.durationMinutes * 60000)}</strong>
              <p>{booking.title}</p>
              <Button type="button" variant="primary" onClick={() => onFocus(booking)}>
                Reserve {duration(booking.durationMinutes)}
              </Button>
            </>
          ) : opening ? (
            <>
              <h2>{choosing ? 'Selected opening' : 'Longest opening'}</h2>
              <strong>{span(opening.start, opening.end)}</strong>
              <p>{task ? 'Choose a shorter issue.' : duration(opening.minutes) + ' available'}</p>
            </>
          ) : choosing ? (
            <>
              <h2>That opening is no longer available</h2>
              <Button variant="pill" onClick={() => chooseEnd(undefined)}>
                Check availability
              </Button>
            </>
          ) : (
            <h2>No openings left today</h2>
          )}
        </div>
      </motion.div>
    </div>
  )
}
