import { useState } from 'react'
import { DraftDialog } from '../../../design-system/DraftDialog'
import { Field, Input, Notice, Select } from '../../../design-system/primitives'
import type { RecordItem } from '../../../workspace'
import { GrantControls } from '../onboarding/GrantControls'
import type { Task } from '../onboarding/model'
import type { Removal } from './model'

type Props = {
  person: RecordItem
  task: Task
  today: string
  close: () => void
  save: (row: RecordItem) => Promise<void>
}

type SystemProps = Omit<Props, 'close'>
export type Verification = Pick<Removal, 'outcome' | 'note'>
export const initialVerification: Verification = { outcome: 'Removed', note: '' }

export async function recordRemoval(
  { person, task, today, save }: SystemProps,
  outcome: Removal['outcome'],
  note: string,
) {
  const plan = person.offboarding!
  const entry = { system: task.title, outcome, note: note.trim(), date: today }
  await save({ ...person, offboarding: { ...plan, removals: [...plan.removals, entry] } })
}

export function RemovalReview({
  person,
  task,
  today,
  save,
  busy,
  lock,
  draft,
  change,
}: SystemProps & {
  busy: boolean
  lock: (busy: boolean) => void
  draft: Verification
  change: (draft: Verification) => void
}) {
  const evidence = person.offboarding!.removals.find((r) => r.system === task.title)
  if (evidence)
    return (
      <>
        <Notice>
          {evidence.outcome} · {evidence.date}
        </Notice>
        <small>{evidence.note}</small>
      </>
    )
  if (task.access?.binding?.account)
    return (
      <>
        <Notice>
          Check this membership first. Approval removes only this membership immediately. The account stays
          open.
        </Notice>
        <GrantControls
          {...{ person, task, busy, lock }}
          recordRemoval={(result) =>
            recordRemoval(
              { person, task, today, save },
              result,
              result === 'Removed'
                ? 'Provider confirmed membership was removed.'
                : 'Provider found no current membership.',
            )
          }
        />
      </>
    )
  return (
    <>
      <Notice>
        Remove access and cancel outstanding invitations outside Span, then record what you verified.
      </Notice>
      <div className="em-field">
        Result
        <Select
          label="Removal result"
          options={(['Removed', 'No access'] as const).map((value) => ({ value, label: value }))}
          value={draft.outcome}
          onChange={(outcome) => change({ ...draft, outcome })}
        />
      </div>
      <Field className="em-field">
        Verification note
        <Input
          aria-required="true"
          maxLength={300}
          placeholder="What did you check? No passwords or tokens."
          value={draft.note}
          onChange={(event) => change({ ...draft, note: event.target.value })}
        />
      </Field>
    </>
  )
}

export function RemovalDialog({ close, ...props }: Props) {
  const { person, task } = props
  const plan = person.offboarding!
  const manual = !task.access?.binding?.account && !plan.removals.some((r) => r.system === task.title)
  const [busy, lock] = useState(false)
  const [draft, change] = useState(initialVerification)
  return (
    <DraftDialog
      size="drawer"
      title={task.title}
      className="ob-drawer"
      close={close}
      dirty={manual && !!draft.note}
      working={busy}
      disabled={manual && !draft.note.trim()}
      action={manual ? 'Record verification' : 'Close'}
      onSave={async () => {
        if (manual) await recordRemoval(props, draft.outcome, draft.note)
      }}
    >
      <h3>{person.title} · Access removal</h3>
      <small>
        Last working day {plan.lastDay} · Previous status {task.access?.status}
        {task.access?.level && ' · ' + task.access.level}
      </small>
      <RemovalReview {...props} {...{ busy, lock, draft, change }} />
    </DraftDialog>
  )
}
