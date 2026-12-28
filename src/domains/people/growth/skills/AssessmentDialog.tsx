import { useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { DraftDialog } from '../../../../design-system/DraftDialog'
import { Button, Select, toast } from '../../../../design-system/primitives'
import { evidenceLabel } from '../notes'
import type { ViewProps } from '../types'
import {
  assessmentError,
  availablePeriods,
  evidenceOptions,
  period,
  updateRating,
  withReview,
  type Review,
} from './assessment'
import { levels, skills } from './rubric'
import { RatingEditor } from './RatingEditor'

type Props = Pick<ViewProps, 'items' | 'person' | 'today' | 'drafts'> & {
  requested?: string
  pending: { quarter: string }[]
  review?: Review
  start: number
  close: () => void
  select: (quarter: string) => void
}

export function AssessmentDialog({
  person,
  items,
  today,
  drafts,
  review,
  requested,
  pending,
  start,
  select,
  close,
}: Props) {
  const history = person.skillReviews ?? []
  const periods = review ? [review.quarter] : availablePeriods(history, today)
  const [initial] = useState<Review>(
    () => review ?? { quarter: requested ?? periods[0], target: history[0]?.target ?? 0, ratings: {} },
  )
  const [draft, set] = useState(initial)
  const independent = !!draft.submission || pending.some((r) => r.quarter === draft.quarter)
  const [index, pick] = useState(start)
  const skill = skills[index]
  const sources = evidenceOptions(items, person).map((r) => ({ value: r.id, label: evidenceLabel(r) }))
  const error = assessmentError(draft)
  const changed = JSON.stringify(initial) !== JSON.stringify(draft)
  const count = Object.values(draft.ratings).filter((r) => r.manager || r.self).length
  const save = async () => {
    const record = drafts.forRecord(person)
    record.update({ skillReviews: withReview(history, draft) })
    if (!(await record.commit())) {
      const failed = drafts.forRecord(person)
      failed.discard()
      throw Error(failed.error || 'Could not save assessment.')
    }
    select(draft.quarter)
    toast.success('Assessment saved')
  }
  return (
    <DraftDialog
      title={'Skills · ' + person.title}
      action="Save assessment"
      className="skill-editor"
      dirty={changed}
      disabled={!!error || !changed}
      onSave={save}
      close={close}
      footerStart={() => (
        <small className="skill-message" role="status">
          {error || count + ' of ' + skills.length + ' rated'}
        </small>
      )}
    >
      <div className="skill-fields">
        <div className="em-field">
          Quarter
          <Select
            label="Assessment quarter"
            value={draft.quarter}
            disabled={!!review || !!requested || (changed && !!count)}
            options={periods.map((value) => ({ value, label: period(value) }))}
            onChange={(quarter) => set({ ...draft, quarter })}
          />
        </div>
        <div className="em-field">
          Target level
          <Select
            label="Target level"
            value={String(draft.target)}
            options={[
              { value: '0', label: 'Choose level', disabled: true },
              ...levels.map((label, i) => ({ label: i + 1 + ' · ' + label, value: String(i + 1) })),
            ]}
            onChange={(value) => set({ ...draft, target: Number(value) })}
          />
        </div>
      </div>
      <div className="line skill-step">
        <Select
          label="Competency"
          value={skill.id}
          options={skills.map(({ id, name }, i) => {
            const rating = draft.ratings[id]
            return {
              value: id,
              label: i + 1 + '. ' + name,
              shortcut:
                rating?.manager || rating?.self
                  ? rating.note.trim() || (rating.selfNote && !rating.manager)
                    ? '✓'
                    : 'Add example'
                  : '',
            }
          })}
          onChange={(id) => pick(skills.findIndex((s) => s.id === id))}
        />
        <Button
          variant="quiet"
          aria-label="Previous competency"
          disabled={!index}
          onClick={() => pick(index - 1)}
        >
          <ChevronLeft />
        </Button>
        <Button
          variant="quiet"
          aria-label="Next competency"
          disabled={index === skills.length - 1}
          onClick={() => pick(index + 1)}
        >
          <ChevronRight />
        </Button>
      </div>
      {independent && (
        <small>
          {draft.submission
            ? 'The submitted self-assessment is read-only.'
            : 'Your ratings are private. Compare after both assessments are saved.'}
        </small>
      )}
      <RatingEditor
        perspective={independent ? 'manager' : undefined}
        key={skill.id}
        skill={skill}
        target={draft.target}
        row={draft.ratings[skill.id]}
        sources={sources}
        change={(patch) => set(updateRating(draft, skill.id, patch))}
      />
    </DraftDialog>
  )
}
