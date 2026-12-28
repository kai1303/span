import { useState } from 'react'
import { Button, Notice } from '../../../design-system/primitives'
import type { RecordItem } from '../../../workspace'
import { AccessForm } from './AccessEditor'
import { JourneySystems, type SystemActionProps } from './JourneySystems'
import { systemList, type Plan, type Task } from './model'

type Props = SystemActionProps & {
  person: RecordItem
  people: RecordItem[]
  plan: Plan
  today: string
  save: (person: RecordItem) => Promise<void>
  busy: boolean
  lock: (busy: boolean) => void
  drafts: Map<string, Task>
  edit: (drafts: Map<string, Task>) => void
}

export function AccessStack({
  person,
  people,
  plan,
  today,
  save,
  busy,
  lock,
  drafts,
  edit,
  systemAction,
  setSystemAction,
}: Props) {
  const [error, report] = useState('')
  const systems = plan.lists[1]
  function render(task: Task, saveTask: (next: Task) => Promise<void>) {
    const draft = drafts.get(task.title)
    function change(next?: Task) {
      const updates = new Map(drafts)
      if (next) updates.set(task.title, next)
      else updates.delete(task.title)
      edit(updates)
      report('')
    }
    const duplicate =
      draft &&
      systems.some((t) => t !== task && t.title.trim().toLowerCase() === draft.title.trim().toLowerCase())
    async function store(next: Task) {
      await saveTask({ ...next, title: next.title.trim() })
      change()
    }
    async function record() {
      if (!draft || busy) return
      lock(true)
      try {
        await store(draft)
      } catch (e) {
        report(e instanceof Error ? e.message : 'Could not save access.')
      } finally {
        lock(false)
      }
    }
    return (
      <div className="ob-system-review">
        <AccessForm
          inline
          schedule={plan.stage <= 1}
          edit={change}
          {...{ person, people, task, today, busy, lock, draft, store }}
        />
        {(error || duplicate) && <Notice role="alert">{error || 'This system is already listed.'}</Notice>}
        {draft && (
          <div className="line ob-line">
            <Button
              variant="primary"
              disabled={busy || duplicate || !systemList.safeParse([draft]).success}
              onClick={() => void record()}
            >
              Save access
            </Button>
            <Button variant="quiet" disabled={busy} onClick={() => change()}>
              Discard draft
            </Button>
          </div>
        )}
      </div>
    )
  }
  return (
    <JourneySystems
      {...{ person, people, systems, plan, busy, lock, save, systemAction, setSystemAction, render }}
      drafts={[...drafts.keys()]}
      preview={drafts}
      clearError={() => report('')}
    />
  )
}
