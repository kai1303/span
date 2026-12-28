import { OfferStage, type OfferActions } from './OfferStage'
import { useEffect, useState, type ReactNode } from 'react'
import { ChevronsDownUp, ChevronsUpDown, Plus } from 'lucide-react'
import { Anchor, Button, DatePicker, Field, TextArea, Tooltip } from '../../design-system/primitives'
import { parseDay } from '../../design-system/dates'
import { current, type Candidate, type CandidateData, type Position, type Stage } from './model'
import { candidateSteps } from './candidateSteps'
import { TimelineReview, type Jump } from './TimelineReview'
import { InterviewEditor, type InterviewActions } from './InterviewEditor'
import './timeline.css'

type Props = {
  row: Candidate
  position?: Position
  now: Date
  today: string
  change: (patch: Partial<CandidateData>) => void
  originalCount: number
  interview?: number
  jump?: Jump
  actions?: InterviewActions
  offer: OfferActions
  busy: boolean
  children: ReactNode
}

const dateFormat = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' })

export function CandidateHistory({
  row,
  position,
  now,
  today,
  change,
  originalCount,
  interview,
  jump,
  actions,
  offer,
  busy,
  children,
}: Props) {
  const { steps, summary } = candidateSteps(row, position, today, now)
  const stage = current(row).stage
  const { outreach, memberId, cvPdf } = row.candidate
  const incomplete = outreach.findIndex((o) => !o.day || !o.note.trim())
  const [editing, edit] = useState<{ index: number; stage: Stage } | undefined>(
    incomplete < 0 ? undefined : { index: incomplete, stage },
  )
  const [expanded, setExpanded] = useState<Stage[]>([jump?.stage ?? stage])
  const all = steps.every((s) => expanded.includes(s.stage))
  const expandLabel = all ? 'Collapse all stages' : 'Expand all stages'
  function reveal(name: Stage) {
    setExpanded((old) => (old.includes(name) ? old : [...old, name]))
  }
  useEffect(() => {
    if (jump) reveal(jump.stage)
  }, [jump])
  const { upcoming, due } = summary
  const progress = [due ? 'Feedback due · ' + due : '', upcoming ? 'Upcoming · ' + upcoming : '']
    .filter(Boolean)
    .join(' · ')
  function update(index: number, patch: Partial<CandidateData['outreach'][number]>) {
    change({ outreach: outreach.map((o, i) => (i === index ? { ...o, ...patch } : o)) })
  }
  function add() {
    change({ outreach: [{ day: today, note: '' }, ...outreach] })
    edit({ index: 0, stage })
    reveal(stage)
  }
  function remove(index: number) {
    change({ outreach: outreach.filter((_, i) => i !== index) })
    edit(undefined)
  }

  return (
    <div className="hi-journey">
      <div className="line hi-journey-head">
        <h3>Hiring journey</h3>
        <Button variant="quiet" disabled={outreach.length >= 500 || incomplete >= 0} onClick={add}>
          <Plus aria-hidden />
          Add contact note
        </Button>
        <Tooltip
          aria-label={expandLabel}
          hint={expandLabel}
          disabled={busy || incomplete >= 0}
          onClick={() => setExpanded(all ? [] : steps.map((s) => s.stage))}
        >
          {all ? <ChevronsDownUp /> : <ChevronsUpDown />}
        </Tooltip>
      </div>
      {progress && (
        <div className="hi-stage-progress" role="region" aria-label="Interview summary">
          {progress}
        </div>
      )}
      <ol className="hi-timeline" aria-label="Hiring stages">
        {steps.map((step) => {
          const selected = stage === step.stage
          const { group, visits } = step
          const open = expanded.includes(step.stage)
          const notes = step.notes.filter((n) => n.index !== editing?.index || editing.stage === step.stage)
          // Keep a date change in its original editor until Done so focus isn't lost.
          if (editing?.stage === step.stage && !notes.some((n) => n.index === editing.index))
            notes.unshift({ kind: 'contact', index: editing.index, ...outreach[editing.index] })
          return (
            <TimelineReview
              key={step.stage}
              {...{ step, row, position, open }}
              current={selected}
              toggle={() =>
                open ? setExpanded(expanded.filter((name) => name !== step.stage)) : reveal(step.stage)
              }
              jump={jump?.stage === step.stage ? jump : undefined}
              busy={
                (step.stage === 'CV screening' && busy) || (incomplete >= 0 && editing?.stage === step.stage)
              }
            >
              {visits.length > 1 && (
                <small className="hi-visits">
                  {visits
                    .map(
                      (v) =>
                        dateFormat.format(parseDay(v.day)) +
                        ' (' +
                        v.duration +
                        (v.duration === 1 ? ' day' : ' days') +
                        ')',
                    )
                    .join(' · ')}
                </small>
              )}
              {step.stage === 'Sourced' && (
                <div className="hi-steps">
                  <span>
                    {position?.title || 'Talent pool'}
                    {cvPdf && ' · ' + cvPdf.name}
                  </span>
                  {selected && (
                    <Button variant="pill" onClick={() => reveal('CV screening')}>
                      Review CV
                    </Button>
                  )}
                </div>
              )}
              {step.stage === 'CV screening' && children}
              {group && (
                <InterviewEditor
                  {...{ group, row, today, now, change, originalCount, interview }}
                  actions={selected ? actions : undefined}
                />
              )}
              {step.stage === 'Offer' && <OfferStage {...{ row, position, today, change, offer }} />}
              {visits[0]?.reason && <p>{visits[0].reason}</p>}
              {step.stage === 'Hired' && memberId && (
                <div className="hi-links">
                  <Anchor href={'#/team/' + memberId}>View Team profile</Anchor>
                  <Anchor href={'#/onboarding/' + memberId}>View onboarding</Anchor>
                </div>
              )}
              {notes.map((event) => {
                const { index, day } = event
                const date = <time dateTime={day}>{day && dateFormat.format(parseDay(day))}</time>
                const editor = editing?.index === index
                return (
                  <div key={index} className="hi-contact">
                    <div className="line">
                      <span>Contact note</span>
                      {date}
                      <Button
                        className="hi-event-action"
                        variant="quiet"
                        aria-label={editor ? 'Done editing contact note' : 'Edit contact note'}
                        disabled={incomplete >= 0}
                        onClick={() => {
                          edit(editor ? undefined : { index, stage: step.stage })
                          if (editor) reveal(steps.find((s) => s.notes.some((n) => n.index === index))!.stage)
                        }}
                      >
                        {editor ? 'Done' : 'Edit'}
                      </Button>
                    </div>
                    {editor ? (
                      <div className="hi-note-editor hi-steps">
                        <div className="line">
                          <DatePicker
                            label="Contact date"
                            value={day}
                            required
                            max={today}
                            onChange={(day) => update(index, { day })}
                          />
                          <Button
                            variant="quiet"
                            aria-label="Remove contact note"
                            onClick={() => remove(index)}
                          >
                            Remove
                          </Button>
                        </div>
                        <Field className="em-field">
                          <TextArea
                            aria-label="Contact note"
                            placeholder="What did you discuss?"
                            required
                            autoFocus
                            rows={2}
                            maxLength={4096}
                            value={event.note}
                            onChange={(e) => update(index, { note: e.target.value })}
                          />
                        </Field>
                      </div>
                    ) : (
                      <p>{event.note}</p>
                    )}
                  </div>
                )
              })}
            </TimelineReview>
          )
        })}
      </ol>
      {summary.groups.length > 0 && (
        <small className="hi-local-time">Times are local. Send calendar invitations separately.</small>
      )}
    </div>
  )
}
