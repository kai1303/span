import { useState, type ReactNode } from 'react'
import { DraftDialog } from '../../../design-system/DraftDialog'
import { Field, Input, Notice, Select } from '../../../design-system/primitives'
import type { RecordItem } from '../../../workspace'
import { AccessFields } from './AccessFields'
import { GrantControls } from './GrantControls'
import { accessStates, displayDay, pendingAccess, systemList, type Access, type Task } from './model'
import { bindingSchema } from './provisioning'

type Props = {
  person: RecordItem
  task?: Task
  people: RecordItem[]
  today: string
  schedule: boolean
  store: (t: Task) => Promise<void>
}

export function AccessEditor({ close, ...props }: Props & { close: () => void }) {
  const [busy, lock] = useState(false)
  const [draft, edit] = useState<Task>()
  return (
    <DraftDialog
      title={props.task?.title ?? 'Add system'}
      action="Save access"
      size="drawer"
      className="ob-drawer"
      close={close}
      dirty={!!draft}
      working={busy}
      disabled={!draft || !systemList.safeParse([draft]).success}
      onSave={() => props.store({ ...draft!, title: draft!.title.trim() })}
    >
      <AccessForm {...props} {...{ draft, edit, busy, lock }} />
    </DraftDialog>
  )
}

type FormProps = Props & {
  draft?: Task
  edit: (task: Task) => void
  busy: boolean
  lock: (busy: boolean) => void
  inline?: boolean
}

export function AccessForm({
  person,
  task,
  people,
  today,
  schedule,
  store,
  draft,
  edit,
  busy,
  lock,
  inline,
}: FormProps) {
  const row = draft ?? task ?? { title: '', owner: '', done: false, offset: 0, access: pendingAccess() }
  const a = row.access!
  const skipped = a.status === 'Not required'
  function change(fields: Partial<Task>, access: Partial<Access> = {}) {
    if (busy) return
    const next = { ...a, ...access }
    if (
      'binding' in access ||
      ((a.binding || row.done) &&
        (fields.owner !== undefined || access.level !== undefined || fields.title !== undefined))
    )
      next.status = 'Pending'
    const done = next.status === 'Verified' || next.status === 'Not required'
    next.date = done ? (a.status === next.status ? a.date : today) : ''
    edit({ ...row, ...fields, access: next, done })
  }
  return (
    <>
      <SystemDetails {...{ people, row, change, schedule, inline }} showName={!task || inline}>
        <div className="em-field">
          Status
          <Select
            label="Access status"
            value={a.status}
            options={accessStates.map((value) => ({ value, label: value }))}
            onChange={(status) => change({}, { status })}
          />
        </div>
        <Field className="em-field">
          {skipped ? 'Reason' : 'Verification note'}
          <Input
            maxLength={300}
            required={skipped}
            placeholder={skipped ? 'Why is access unnecessary?' : 'No credentials or secrets'}
            value={a.note}
            onChange={(e) => change({}, { note: e.target.value })}
          />
        </Field>
      </SystemDetails>
      {person.offboarding && <small>Add a missing system for review. This does not grant access.</small>}
      {!person.offboarding &&
        a.binding &&
        !row.done &&
        (!bindingSchema.safeParse(a.binding).success ? (
          <small>Check the destination and account format.</small>
        ) : !a.binding.account || !row.owner ? (
          <small>Link the employee account and assign an owner to check membership.</small>
        ) : draft ? (
          <small>
            {inline
              ? 'Save access to check this membership.'
              : 'Save these details and reopen the system to review access.'}
          </small>
        ) : (
          task && <GrantControls {...{ task, person, store, busy, lock }} />
        ))}
      {(!a.binding || skipped || a.status === 'Verified' || a.status === 'Granted') && (
        <Notice>
          {skipped
            ? 'Record the owner and reason for this exception.'
            : a.status === 'Verified'
              ? 'Confirm the person tested this level of access. Verification date ' +
                displayDay(a.date) +
                '.'
              : a.status === 'Pending'
                ? 'Choose an owner and access level before requesting access. Changes to verified access require a new check.'
                : 'Record the owner and access level. Mark Verified only after the person has tested access.'}
        </Notice>
      )}
    </>
  )
}

export function SystemDetails({
  people,
  row,
  change,
  schedule,
  inline,
  showName,
  children,
}: {
  people: RecordItem[]
  row: Task
  change: (fields: Partial<Task>, access?: Partial<Access>) => void
  schedule: boolean
  inline?: boolean
  showName?: boolean
  children?: ReactNode
}) {
  const owners = [{ value: '', label: 'Unassigned' }, ...people.map((p) => ({ value: p.id, label: p.title }))]
  return (
    <>
      {showName && (
        <Field className="em-field">
          System name
          <Input
            autoFocus={!row.title}
            maxLength={160}
            required
            value={row.title}
            onChange={(e) => change({ title: e.target.value })}
          />
        </Field>
      )}
      <div className={inline ? 'ob-access-fields' : 'ob-edit-fields'}>
        <div className="em-field">
          Owner
          <Select
            label="Access owner"
            value={row.owner}
            options={owners}
            onChange={(owner) => change({ owner })}
          />
        </div>
        <AccessFields access={row.access!} change={(fields) => change({}, fields)} />
        {schedule && (
          <Field className="em-field">
            Days from start
            <Input
              type="number"
              min={-365}
              max={730}
              required
              value={Number.isFinite(row.offset) ? row.offset : ''}
              onChange={(e) => change({ offset: e.target.valueAsNumber })}
            />
          </Field>
        )}

        {children}
      </div>
    </>
  )
}
