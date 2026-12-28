import { useState } from 'react'
import { DraftDialog } from '../../design-system/DraftDialog'
import { Button, DatePicker, Field, Select, TextArea } from '../../design-system/primitives'
import { current, move, outcomes, type Candidate, type Position, type Stage } from './model'
import { moveOptions, nextStage } from './board'

type Props = {
  row: Candidate
  position?: Position
  today: string
  hasUpcoming: boolean
  save: (row: Candidate) => Promise<void>
  close: () => void
  review: (section: 'Profile' | 'Interviews') => void
}

export function MoveCandidateDialog({ row, position, today, hasUpcoming, save, close, review }: Props) {
  const from = current(row)
  const initial = nextStage(row, position) ?? from.stage
  const [stage, choose] = useState<Stage>(initial)
  const [date, when] = useState(today)
  const [reason, explain] = useState('')
  const closing = outcomes.some((s) => s === stage)
  const hiring = stage === 'Hired'
  const needsReason = closing && !hiring
  const needsPosition = (stage === 'Offer' || hiring) && !position
  const needsCancellation = closing && hasUpcoming
  return (
    <DraftDialog
      size="compact"
      className="hi-form"
      title={'Move ' + row.title}
      action={hiring ? 'Hire and add to Team' : closing ? 'Confirm decision' : 'Move candidate'}
      disabled={stage === from.stage || needsPosition || needsCancellation || (needsReason && !reason.trim())}
      dirty={stage !== initial || date !== today || !!reason}
      close={close}
      onSave={() => save(move(row, stage, date, needsReason ? reason.trim() : ''))}
    >
      <small>
        {position?.title || 'Talent pool'} · {from.stage} since {from.day}
      </small>
      <div className="em-fields">
        <div className="em-field">
          Stage
          <Select
            label="Stage"
            options={moveOptions(row, position).map((value) => ({ value, label: value }))}
            value={stage}
            onChange={choose}
          />
        </div>
        <div className="em-field">
          Effective date
          <DatePicker
            label="Effective date"
            required
            value={date}
            min={from.day}
            max={today}
            onChange={when}
          />
        </div>
      </div>
      {needsPosition ? (
        <div className="hi-steps">
          <small>Choose a position before making an offer.</small>
          <Button variant="pill" onClick={() => review('Profile')}>
            Open profile
          </Button>
        </div>
      ) : needsCancellation ? (
        <div className="hi-steps">
          <small>Cancel upcoming interviews before closing the application.</small>
          <Button variant="pill" onClick={() => review('Interviews')}>
            Review interviews
          </Button>
        </div>
      ) : (
        closing && (
          <>
            {needsReason && (
              <Field className="em-field">
                Decision reason
                <TextArea
                  rows={3}
                  required
                  maxLength={4096}
                  value={reason}
                  onChange={(e) => explain(e.target.value)}
                />
              </Field>
            )}
            <small className="hi-warning">
              {hiring
                ? 'Accepting this offer creates a Team profile and starts onboarding.'
                : 'This closes the application and keeps its history.'}{' '}
              This decision is final.
            </small>
          </>
        )
      )}
    </DraftDialog>
  )
}
