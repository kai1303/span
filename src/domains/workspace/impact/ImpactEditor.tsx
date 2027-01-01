import { useState } from 'react'
import {
  DatePicker,
  DraftDialog,
  Field,
  Input,
  TextArea,
  Select,
  Button,
  toast,
} from '../../../design-system'
import { categories, stages, type Impact, type Goal, type WriteImpact } from './model'

type Props = {
  initial: Impact
  exists: boolean
  revision: number
  write: WriteImpact
  goals: Goal[]
  today: string
  close: () => void
}
const names = {
  entry: 'journal entry',
  goal: 'growth goal',
  focus: 'focus log',
  assessment: 'self-assessment',
}
const options = (values: readonly string[]) => values.map((value) => ({ value, label: value }))

export function ImpactEditor({ initial, exists, revision, write, goals, today, close }: Props) {
  const [row, set] = useState(initial)
  const dirty = JSON.stringify(initial) !== JSON.stringify(row)
  const name = names[row.kind]
  const valid =
    row.kind === 'focus'
      ? [row.actual, row.planned, row.interruptions].every((n) => Number.isInteger(n) && n >= 0 && n <= 1440)
      : row.title.trim() && (row.kind !== 'assessment' || row.note.trim())
  const save = async (method: 'PUT' | 'POST' | 'DELETE') => {
    await write(row, method, revision)
    toast.success(method === 'DELETE' ? 'Deleted' : 'Saved to My progress')
  }
  const changeDate = (date: string) => set({ ...row, date })
  return (
    <DraftDialog
      title={(exists ? 'Edit ' : 'New ') + name}
      action={'Save ' + name}
      dirty={dirty}
      disabled={!valid || (exists && !dirty) || row.note.length > 32000}
      close={close}
      onSave={() => save(exists ? 'PUT' : 'POST')}
      removal={
        exists
          ? {
              name,
              title: row.kind === 'focus' ? row.date : initial.kind !== 'focus' ? initial.title : name,
              remove: () => save('DELETE'),
            }
          : undefined
      }
    >
      <div className="impact-form">
        {row.kind !== 'focus' && (
          <Field>
            {row.kind === 'goal' ? 'Skill or goal' : 'Title'}
            <Input
              autoFocus
              required
              value={row.title}
              maxLength={240}
              onChange={(e) => set({ ...row, title: e.target.value })}
            />
          </Field>
        )}
        {row.kind === 'focus' ? (
          <strong>{row.date}</strong>
        ) : row.kind === 'assessment' ? (
          <small>
            Review period · {row.start} – {row.date}
          </small>
        ) : (
          <div className="line">
            <span>{row.kind === 'goal' ? 'Target date' : 'Entry date'}</span>
            <DatePicker
              required
              max={row.kind === 'entry' ? today : undefined}
              label={row.kind === 'goal' ? 'Target date' : 'Entry date'}
              value={row.date}
              onChange={changeDate}
            />
          </div>
        )}
        {row.kind === 'entry' && (
          <>
            <div className="line">
              <span>Category</span>
              <Select
                label="Category"
                value={row.category}
                options={options(categories)}
                onChange={(value) => set({ ...row, category: value as typeof row.category })}
              />
            </div>
            {goals.length > 0 && (
              <div className="line">
                <span>Growth goal</span>
                <Select
                  label="Growth goal"
                  value={row.goalId || 'none'}
                  options={[
                    { value: 'none', label: 'No goal' },
                    ...goals.map((g) => ({ value: g.id, label: g.title })),
                  ]}
                  onChange={(v) => set({ ...row, goalId: v === 'none' ? '' : v })}
                />
              </div>
            )}
          </>
        )}
        {row.kind === 'goal' && (
          <div className="line">
            <span>Progress</span>
            <Select
              label="Progress"
              value={row.stage}
              options={options(stages)}
              onChange={(value) => set({ ...row, stage: value as typeof row.stage })}
            />
          </div>
        )}
        {row.kind === 'focus' && (
          <>
            <small>
              Check the planned time against your schedule. Enter actual focus and interruptions yourself.
            </small>
            {(['planned', 'actual', 'interruptions'] as const).map((field) => (
              <Field key={field}>
                {
                  { planned: 'Planned minutes', actual: 'Actual minutes', interruptions: 'Interruptions' }[
                    field
                  ]
                }
                <Input
                  type="number"
                  min={0}
                  max={1440}
                  required
                  value={Number.isNaN(row[field]) ? '' : row[field]}
                  onChange={(e) => set({ ...row, [field]: e.target.valueAsNumber })}
                />
              </Field>
            ))}
          </>
        )}
        <Field>
          {
            {
              goal: 'Career expectation and next step',
              entry: 'Contribution and measurable outcome',
              focus: 'What broke your focus?',
              assessment: 'Self-assessment',
            }[row.kind]
          }
          <TextArea
            placeholder={row.kind === 'entry' ? 'What did you do, and what changed?' : undefined}
            rows={row.kind === 'assessment' ? 13 : 4}
            maxLength={32000}
            value={row.note}
            onChange={(e) => set({ ...row, note: e.target.value })}
          />
        </Field>
        {row.note.length > 32000 && (
          <small role="alert">Shorten the draft by {row.note.length - 32000} characters to save.</small>
        )}
        {row.kind === 'goal' && (
          <Field>
            Private feedback
            <TextArea
              rows={3}
              maxLength={4000}
              value={row.feedback}
              onChange={(e) => set({ ...row, feedback: e.target.value })}
            />
          </Field>
        )}
        {row.kind === 'assessment' && (
          <Button
            variant="pill"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(row.title + '\n\n' + row.note)
                toast.success('Copied self-assessment')
              } catch {
                toast.error('Select the text to copy it manually.')
              }
            }}
          >
            Copy assessment
          </Button>
        )}
      </div>
    </DraftDialog>
  )
}
