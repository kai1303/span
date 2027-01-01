import { useState, type ReactNode } from 'react'
import { NotebookPen } from 'lucide-react'
import { Button, Checkbox, Disclosure, EmptyState, Field, Panel } from '../../../design-system'
import { draftAssessment, type Goal, type Entry, type Assessment } from './model'

type Props = {
  entries: Entry[]
  goals: Goal[]
  assessments: Assessment[]
  start: string
  today: string
  periodPicker: ReactNode
  edit: (entry: Assessment) => void
}

export function AssessmentView({ entries, goals, assessments, start, today, periodPicker, edit }: Props) {
  const [omit, exclude] = useState<string[]>([])
  const selected = entries.filter((e) => !omit.includes(e.id))
  const included = goals.filter((g) => !omit.includes(g.id))
  return (
    <>
      <div className="line">
        <h2>Self-assessments</h2>
        <div className="line end">
          {periodPicker}
          <Button variant="primary" onClick={() => edit(draftAssessment(start, today, selected, included))}>
            <NotebookPen /> Draft assessment
          </Button>
        </div>
      </div>
      <small>
        {start} – {today} · {selected.length} saved outcomes and{' '}
        {included.filter((g) => g.stage !== 'Demonstrated').length} open goals. Edit before copying. Feedback
        and focus notes stay out.
      </small>
      {entries.length + goals.length > 0 && (
        <Disclosure label="Choose outcomes and goals">
          <Panel className="pane impact-record">
            {[...entries, ...goals].map((row) => (
              <Field className="line" key={row.id}>
                <Checkbox
                  checked={!omit.includes(row.id)}
                  onChange={(e) =>
                    exclude(e.target.checked ? omit.filter((id) => id !== row.id) : [...omit, row.id])
                  }
                />
                <small>{row.kind === 'entry' ? row.date : 'Goal'}</small>
                <span>{row.title}</span>
              </Field>
            ))}
          </Panel>
        </Disclosure>
      )}
      {!assessments.length ? (
        <EmptyState>No saved assessments yet. Start a draft to reflect on the selected period.</EmptyState>
      ) : (
        <Panel className="pane impact-list">
          {assessments.map((a) => (
            <div key={a.id} className="impact-record">
              <div className="line">
                <strong>{a.title}</strong>
                <Button className="end" variant="pill" onClick={() => edit(a)}>
                  Open assessment
                </Button>
              </div>
              <small>
                {a.start} – {a.date}
              </small>
              <p>{a.note}</p>
            </div>
          ))}
        </Panel>
      )}
    </>
  )
}
