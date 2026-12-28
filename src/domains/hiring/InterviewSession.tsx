import { useState } from 'react'
import {
  Button,
  Field,
  Input,
  DatePicker,
  TimePicker,
  Select,
  Panel,
  TextArea,
  Pill,
  Switcher,
} from '../../design-system/primitives'
import { active, recommendations, type Candidate, type Interview } from './model'
import { RatingEditor } from './RatingEditor'
import { end } from './queries'
import { completeScorecard } from './interviewReview'
import { shortDate } from './Tables'

type Props = {
  row: Candidate
  index: number
  now: Date
  draft: boolean
  change: (list: Interview[]) => void
}
export function InterviewSession({ row, index, now, draft, change }: Props) {
  const list = row.candidate.interviews
  const r = list[index]
  const review = r.review
  const due = end(r) <= now.getTime()
  const [editing, edit] = useState(false)
  function update(patch: Partial<Omit<Interview, 'round'>>) {
    change(list.map((v, i) => (i === index ? { ...v, ...patch } : v)))
  }
  if (review?.at && completeScorecard(review) && !editing)
    return (
      <Panel className="hi-session hi-steps">
        <small>
          {shortDate(r.day)} · {r.time} · {r.minutes} min
        </small>
        {review.strengths?.trim() && (
          <div>
            <small>Strengths</small>
            <p>{review.strengths}</p>
          </div>
        )}
        {review.concerns?.trim() && (
          <div>
            <small>Concerns</small>
            <p>{review.concerns}</p>
          </div>
        )}
        <Button variant="quiet" onClick={() => edit(true)}>
          Edit scorecard
        </Button>
      </Panel>
    )
  return (
    <Panel className="hi-session hi-steps">
      <div className="line hi-tools">
        <Pill tone={review ? 'positive' : due && !r.canceled ? 'warning' : 'neutral'}>
          {r.canceled ? 'Canceled' : review ? 'Scorecard' : due ? 'Feedback due' : 'Upcoming'}
        </Pill>
        {!review && !!r.interviewer.trim() && (active(row) || !r.canceled) && (
          <Button className="end" variant="quiet" onClick={() => update({ canceled: !r.canceled })}>
            {r.canceled ? 'Restore interview' : 'Cancel interview'}
          </Button>
        )}
        {draft && (
          <Button variant="quiet" onClick={() => change(list.filter((_, i) => i !== index))}>
            Remove draft
          </Button>
        )}
      </div>
      {r.canceled || review ? (
        <small>
          {r.round} · {r.day} at {r.time} · {r.interviewer} · {r.minutes} min
        </small>
      ) : (
        <div className="em-fields">
          <Field className="em-field">
            Interviewer
            <Input
              required
              maxLength={4096}
              value={r.interviewer}
              onChange={(e) => update({ interviewer: e.target.value })}
            />
          </Field>
          <div className="em-field">
            Interview date
            <DatePicker label="Interview date" required value={r.day} onChange={(day) => update({ day })} />
          </div>
          <div className="em-field">
            Start time
            <TimePicker label="Start time" required value={r.time} onChange={(time) => update({ time })} />
          </div>
          <Field className="em-field">
            Duration (minutes)
            <Input
              type="number"
              min={1}
              max={480}
              required
              value={r.minutes || ''}
              onChange={(e) => update({ minutes: Number(e.target.value) })}
            />
          </Field>
        </div>
      )}

      {!r.canceled && due && !review && (
        <Button
          variant="pill"
          onClick={() => update({ review: { at: 0, score: 0, recommendation: '', feedback: '' } })}
        >
          Add scorecard
        </Button>
      )}
      {review && (
        <>
          <div className="em-fields">
            <div className="em-field">
              Score out of 5
              <Switcher
                label="Score out of 5"
                options={[1, 2, 3, 4, 5]}
                value={review.score || undefined}
                onChange={(score) => update({ review: { ...review, score } })}
              />
            </div>
            <div className="em-field">
              Recommendation
              <Select
                required
                label="Recommendation"
                options={recommendations.map((value) => ({ value, label: value }))}
                value={review.recommendation}
                onChange={(recommendation) => update({ review: { ...review, recommendation } })}
              />
            </div>
            <Field className="em-field em-wide">
              Interview feedback
              <TextArea
                required
                rows={3}
                maxLength={4096}
                value={review.feedback}
                onChange={(e) => update({ review: { ...review, feedback: e.target.value } })}
              />
            </Field>
          </div>
          <RatingEditor
            ratings={review.ratings ?? []}
            change={(ratings) => update({ review: { ...review, ratings } })}
            suggestions={list.flatMap((i) =>
              i !== r && i.round === r.round && !i.canceled
                ? (i.review?.ratings?.map((r) => r.criterion.trim()) ?? [])
                : [],
            )}
          />
          {(['strengths', 'concerns'] as const).map((key) => (
            <Field className="em-field" key={key}>
              {key === 'strengths' ? 'Strengths' : 'Concerns'}
              <TextArea
                rows={2}
                maxLength={4096}
                value={review[key] ?? ''}
                onChange={(e) => update({ review: { ...review, [key]: e.target.value } })}
              />
            </Field>
          ))}
          <Button variant="quiet" onClick={() => update({ review: undefined })}>
            Remove scorecard
          </Button>
        </>
      )}
    </Panel>
  )
}
