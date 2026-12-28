import { useState } from 'react'
import { Button, Notice } from '../../../design-system/primitives'
import type { RecordItem } from '../../../workspace'
import { JourneySystems, type SystemActionProps } from '../onboarding/JourneySystems'
import type { Task } from '../onboarding/model'
import { RemovalReview, initialVerification, recordRemoval, type Verification } from './RemovalDialog'
import type { Departure } from './model'

type Props = SystemActionProps & {
  onListChanged: () => void
  person: RecordItem
  people: RecordItem[]
  systems: Task[]
  today: string
  plan: Departure
  readOnly: boolean
  busy: boolean
  lock: (busy: boolean) => void
  drafts: Map<string, Verification>
  edit: (drafts: Map<string, Verification>) => void
  save: (row: RecordItem) => Promise<void>
}

export function RemovalStack({
  person,
  people,
  systems,
  today,
  plan,
  readOnly,
  busy,
  lock,
  drafts,
  edit,
  save,
  systemAction,
  setSystemAction,
  onListChanged,
}: Props) {
  const [error, report] = useState('')
  function render(task: Task) {
    const draft = drafts.get(task.title) ?? initialVerification
    const manual = !task.access?.binding?.account && !plan.removals.some((r) => r.system === task.title)
    function change(next: Verification) {
      const updates = new Map(drafts)
      if (next.note || next.outcome !== initialVerification.outcome) updates.set(task.title, next)
      else updates.delete(task.title)
      edit(updates)
      report('')
    }
    async function record() {
      lock(true)
      try {
        await recordRemoval({ person, task, today, save }, draft.outcome, draft.note)
        change(initialVerification)
      } catch (e) {
        report(e instanceof Error ? e.message : 'Could not record verification.')
      } finally {
        lock(false)
      }
    }
    return (
      <div className="ob-system-review">
        {manual && <small>Previous access status · {task.access?.status}</small>}
        <RemovalReview {...{ person, task, today, save, busy, lock, draft, change }} />
        {error && <Notice role="alert">{error}</Notice>}
        {manual && (
          <div className="line ob-line">
            <Button variant="primary" disabled={busy || !draft.note.trim()} onClick={() => void record()}>
              Record verification
            </Button>
            {drafts.has(task.title) && (
              <Button variant="quiet" disabled={busy} onClick={() => change(initialVerification)}>
                Discard draft
              </Button>
            )}
          </div>
        )}
      </div>
    )
  }
  return (
    <JourneySystems
      {...{
        person,
        people,
        systems,
        readOnly,
        busy,
        lock,
        save,
        systemAction,
        setSystemAction,
        render,
        onListChanged,
      }}
      departure={plan}
      drafts={[...drafts.keys()]}
      clearError={() => report('')}
    />
  )
}
