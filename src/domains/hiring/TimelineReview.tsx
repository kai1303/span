import { offerSummary } from './offers'
import { useEffect, useId, useRef, type ReactNode } from 'react'
import { Check, ChevronRight, MessageCircle } from 'lucide-react'
import { Button, Collapse } from '../../design-system/primitives'
import { screeningSummary, stale } from './screening'
import { shortDate } from './Tables'
import type { Candidate, Position, Stage } from './model'
import { stageLabel, type Step } from './candidateSteps'
import { Recommendation } from './Recommendation'

export type Jump = { stage: Stage }
type Props = {
  step: Step
  current: boolean
  position?: Position
  row: Candidate
  jump?: Jump
  busy: boolean
  open: boolean
  toggle: () => void
  children: ReactNode
}

function screeningLabel(row: Candidate, position?: Position) {
  const report = row.candidate.screening
  if (!report) return position ? 'Not reviewed' : 'Choose position'
  if (stale(report, position)) return 'Update review'
  const { reviewed, total } = screeningSummary(report)
  return reviewed + ' of ' + total + ' reviewed'
}

function result({ step, row, position }: Props) {
  const { stage, group, skipped } = step
  if (skipped) return 'Skipped'
  if (stage === 'Sourced') return row.candidate.source
  if (stage === 'CV screening') return screeningLabel(row, position)
  if (stage === 'Offer') return offerSummary(row.candidate).status
  if (!group) return 'Closed'
  const { entries, featured, setting, count } = group
  if (!featured)
    return entries.length
      ? 'Canceled'
      : setting.disabled
        ? 'Skipped'
        : 'Not scheduled · ' + setting.minutes + ' min'
  const { reviews: cards, yes } = group
  if (!cards.length)
    return featured.interview.review
      ? 'Draft scorecard'
      : [featured.status, featured.interview.interviewer].filter(Boolean).join(' · ')
  if (count === 1)
    return (
      <>
        {cards[0].score}/5 <Recommendation vote={cards[0].recommendation} />
      </>
    )
  return (
    <>
      {cards.length < count && cards.length + '/' + count + ' reviewed'}
      <Recommendation vote="Yes" count={yes} />
      <Recommendation vote="No" count={cards.length - yes} />
    </>
  )
}

export function TimelineReview(props: Props) {
  const { step, current, jump, busy, open, toggle, children } = props
  const { stage, day, planned, complete } = step
  const duration = step.visits[0]?.duration
  const dateTitle =
    duration === undefined ? day : day + ' · ' + duration + (duration === 1 ? ' day' : ' days')
  const id = useId()
  const header = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!jump) return
    const frame = requestAnimationFrame(() => header.current?.scrollIntoView({ block: 'nearest' }))
    return () => cancelAnimationFrame(frame)
  }, [jump])
  return (
    <li data-current={current} data-planned={planned}>
      <span className="hi-step-dot" aria-hidden>
        {complete && <Check />}
      </span>
      <Button
        ref={header}
        className="hi-step-toggle"
        aria-current={current ? 'step' : undefined}
        aria-expanded={open}
        aria-controls={id}
        disabled={busy}
        onClick={toggle}
      >
        <span className="hi-step-title">
          {stageLabel(stage)}
          {current && <span className="hi-current">Current</span>}
        </span>
        <span className="hi-step-status">
          {!!step.notes.length && (
            <span
              className="hi-note-count"
              aria-label={step.notes.length === 1 ? '1 contact note' : step.notes.length + ' contact notes'}
            >
              <MessageCircle aria-hidden />
              {step.notes.length}
            </span>
          )}
          {day && (
            <time dateTime={day} title={dateTitle}>
              {shortDate(day)}
            </time>
          )}
          {result(props)}
        </span>
        <ChevronRight className="hi-chevron" aria-hidden />
      </Button>
      <Collapse id={id} open={open} preserve className="hi-step-panel">
        <fieldset disabled={!open}>{children}</fieldset>
      </Collapse>
    </li>
  )
}
