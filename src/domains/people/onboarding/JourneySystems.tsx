import { useId, useRef, useState, type ReactNode } from 'react'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import { Button, Collapse, Notice } from '../../../design-system/primitives'
import type { RecordItem } from '../../../workspace'
import type { Departure } from '../offboarding/model'
import { SystemDetails } from './AccessEditor'
import { SystemRows } from './MemberAccess'
import { pendingAccess, systemList, withSystems, type Plan, type Task } from './model'
import { bindingSchema } from './provisioning'

export type SystemAction = 'add' | 'edit' | 'remove'
export type SystemActionProps = {
  systemAction?: SystemAction
  setSystemAction: (action?: SystemAction) => void
}
type Props = SystemActionProps & {
  person: RecordItem
  people: RecordItem[]
  systems: Task[]
  plan?: Plan
  departure?: Departure
  readOnly?: boolean
  busy: boolean
  lock: (busy: boolean) => void
  save: (person: RecordItem) => Promise<void>
  onListChanged?: () => void
  drafts: string[]
  preview?: Map<string, Task>
  render: (task: Task, saveTask: (next: Task) => Promise<void>) => ReactNode
  clearError: () => void
}

export function JourneySystems({
  person,
  people,
  systems,
  plan,
  departure,
  readOnly,
  busy,
  lock,
  save,
  onListChanged,
  systemAction,
  setSystemAction,
  drafts,
  preview,
  render,
  clearError,
}: Props) {
  const [open, expand] = useState<string>()
  // A quick reopen can interrupt the previous form’s exit animation.
  const [formKey, resetForm] = useState(0)
  const id = useId()
  const trigger = useRef<HTMLButtonElement>(null)
  const canManage = !readOnly && !departure?.completed
  const canAdd = canManage && systems.length < 20
  const profile = plan ? { ...person, systemAccess: undefined } : person
  async function reorder(list: Task[]) {
    lock(true)
    try {
      await save(withSystems(profile, list))
    } finally {
      lock(false)
    }
  }
  function toggle(index: number) {
    clearError()
    const title = systems[index].title
    expand(open === title ? undefined : title)
  }
  function finish(title?: string) {
    setSystemAction(undefined)
    expand(title)
    if (!title) requestAnimationFrame(() => trigger.current?.focus())
  }
  async function persist(list: Task[], title?: string) {
    if (!systemList.safeParse(list).success) throw Error('Check the system names and access details.')
    const next = withSystems(profile, list)
    if (person.offboarding) next.offboarding = { ...person.offboarding, inventory: false }
    await save(next)
    onListChanged?.()
    finish(title)
  }
  function details(task: Task) {
    const locked = departure?.completed || departure?.removals.some((r) => r.system === task.title)
    const replace = (next: Task) =>
      persist(
        systems.map((t) => (t === task ? next : t)),
        next.title,
      )
    if (!locked && systemAction === 'remove')
      return (
        <RemoveSystem
          {...{ task, person, busy, lock }}
          cancel={() => finish(task.title)}
          remove={() => persist(systems.filter((t) => t !== task))}
        />
      )
    if (!locked && systemAction === 'edit')
      return (
        <SystemForm
          {...{ task, people, systems, busy, lock }}
          removing
          schedule={false}
          store={replace}
          discard={() => finish(task.title)}
        />
      )
    return (
      <>
        {!locked && (
          <div className="line ob-system-actions">
            {departure && (
              <Button
                variant="quiet"
                disabled={drafts.includes(task.title)}
                onClick={() => {
                  clearError()
                  setSystemAction('edit')
                }}
              >
                <Pencil aria-hidden />
                Edit system
              </Button>
            )}
            <Button
              variant="quiet"
              className="ob-remove-system"
              disabled={drafts.includes(task.title)}
              onClick={() => {
                clearError()
                setSystemAction('remove')
              }}
            >
              <Trash2 aria-hidden />
              Remove system
            </Button>
          </div>
        )}
        {render(task, replace)}
      </>
    )
  }
  return (
    <div className={departure ? 'ob-access departure-access' : 'ob-access'}>
      <SystemRows
        {...{ people, systems, plan, departure }}
        reorder={canManage ? reorder : undefined}
        edit={readOnly ? undefined : toggle}
        inline={
          readOnly ? undefined : { open, drafts, preview, render: details, locked: !!systemAction || busy }
        }
        action={
          canAdd && (
            <Button
              className="ob-add-system"
              variant="pill"
              ref={trigger}
              aria-controls={id}
              aria-expanded={systemAction === 'add'}
              disabled={!!systemAction || busy}
              onClick={() => {
                clearError()
                expand(undefined)
                resetForm((key) => key + 1)
                setSystemAction('add')
              }}
            >
              <Plus aria-hidden />
              Add system
            </Button>
          )
        }
      >
        <Collapse id={id} open={systemAction === 'add'}>
          <SystemForm
            key={formKey}
            {...{ systems, people, busy, lock }}
            store={(task) => persist([...systems, task], task.title)}
            removing={!!departure}
            schedule={!!plan && plan.stage <= 1}
            discard={() => finish()}
          />
        </Collapse>
      </SystemRows>
    </div>
  )
}

function SystemForm({
  task,
  people,
  systems,
  removing,
  schedule,
  busy,
  lock,
  store,
  discard,
}: Pick<Props, 'people' | 'systems' | 'busy' | 'lock'> & {
  removing: boolean
  schedule: boolean
  task?: Task
  store: (task: Task) => Promise<void>
  discard: () => void
}) {
  const [row, edit] = useState<Task>(
    () =>
      task ?? {
        title: '',
        owner: '',
        offset: 0,
        done: false,
        access: pendingAccess(),
      },
  )
  const [error, report] = useState('')
  const name = row.title.trim()
  const binding = row.access?.binding
  const duplicate =
    !!name && systems.some((t) => t !== task && t.title.trim().toLowerCase() === name.toLowerCase())
  const missingAccount = removing && binding && !binding.account
  const invalidBinding = binding && !bindingSchema.safeParse(binding).success
  const valid =
    !duplicate && !missingAccount && row !== task && systemList.safeParse([{ ...row, title: name }]).success
  async function submit() {
    if (!valid || busy) return
    lock(true)
    try {
      await store({ ...row, title: name })
    } catch (e) {
      report(e instanceof Error ? e.message : 'Could not save this system.')
    } finally {
      lock(false)
    }
  }
  return (
    <div className="ob-system-review ob-new-system">
      <SystemDetails
        inline
        showName
        {...{ row, people, schedule }}
        change={(fields, access) => {
          const next = { ...row.access!, ...access }
          // A different system or membership has no verified access history.
          if (fields.title !== undefined || fields.owner !== undefined || access) {
            next.status = 'Pending'
            next.date = ''
          }
          edit({ ...row, ...fields, done: false, access: next })
          report('')
        }}
      />
      {error || duplicate ? (
        <Notice role="alert">{error || 'This system is already listed.'}</Notice>
      ) : (
        <small>
          {invalidBinding
            ? 'Check the destination and account format.'
            : missingAccount
              ? 'Enter the employee account to review this membership.'
              : removing
                ? 'Confirm the inventory again after saving. Provider access stays unchanged.'
                : 'Save the system first, then grant and verify access.'}
        </small>
      )}
      <div className="line ob-line">
        <Button variant="primary" disabled={busy || !valid} onClick={() => void submit()}>
          Save system
        </Button>
        <Button variant="quiet" disabled={busy} onClick={discard}>
          Discard
        </Button>
      </div>
    </div>
  )
}

function RemoveSystem({
  person,
  task,
  busy,
  lock,
  remove,
  cancel,
}: Pick<Props, 'person' | 'busy' | 'lock'> & {
  task: Task
  remove: () => Promise<void>
  cancel: () => void
}) {
  const [error, report] = useState('')
  async function confirm() {
    if (busy) return
    lock(true)
    try {
      await remove()
    } catch (e) {
      report(e instanceof Error ? e.message : 'Could not remove this system.')
    } finally {
      lock(false)
    }
  }
  return (
    <div className="ob-system-review">
      <h3>
        Remove {task.title} from {person.title}’s system list?
      </h3>
      <small>
        This also removes the entry from Team. It won’t revoke access or cancel invitations.
        {person.offboarding && ' Confirm the inventory again after removal.'}
      </small>
      {error && <Notice role="alert">{error}</Notice>}
      <div className="line ob-line">
        <Button autoFocus variant="pill" disabled={busy} onClick={cancel}>
          Keep system
        </Button>
        <Button variant="pill" className="ds-destructive" disabled={busy} onClick={() => void confirm()}>
          Remove from list
        </Button>
      </div>
    </div>
  )
}
