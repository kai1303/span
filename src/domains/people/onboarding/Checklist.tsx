import { AccessFields } from './AccessFields'
import { ReorderList } from '../../../design-system/ReorderList'
import { useState } from 'react'
import { Check, ChevronDown, ChevronRight, Plus, Trash2 } from 'lucide-react'
import { Button, Checkbox, Input, Field, Select } from '../../../design-system/primitives'
import type { RecordItem } from '../../../workspace'
import { SystemIcon } from './SystemIcon'
import { displayDay, due, pendingAccess, stages, type Task, type Plan } from './model'

type Props = {
  plan: Plan
  stage: number
  people: RecordItem[]
  template: boolean
  reorder: (stage: number, tasks: Task[]) => Promise<void>
  change?: (tasks: Task[]) => void
}
export function Checklist({ plan, stage, people, template, change, reorder }: Props) {
  const [expanded, expand] = useState(-1)
  const tasks = plan.lists[stage]
  // Titles can repeat or change while typing. Keep row identity local to this checklist.
  const [keys, setKeys] = useState(() => tasks.map((_, i) => i))
  const taskName = (task: Task) => task.title.trim() || (task.access ? 'New system' : 'New task')
  async function move(next: Task[]) {
    await reorder(stage, next)
    setKeys(next.map((task) => keys[tasks.indexOf(task)]))
    if (expanded >= 0) expand(next.indexOf(tasks[expanded]))
  }
  const owners = [{ value: '', label: 'Unassigned' }, ...people.map((p) => ({ value: p.id, label: p.title }))]
  function patch(index: number, diff: Partial<Task>) {
    change?.(tasks.map((task, i) => (i === index ? { ...task, ...diff } : task)))
  }
  const add = change && (
    <Button
      className={template ? 'end' : undefined}
      variant="pill"
      disabled={tasks.length >= 20}
      onClick={() => {
        change([
          ...tasks,
          {
            title: '',
            offset: tasks.at(-1)?.offset ?? 0,
            owner: '',
            done: false,
            ...(stage === 1 ? { access: pendingAccess() } : {}),
          },
        ])
        setKeys([...keys, Math.max(-1, ...keys) + 1])
        expand(tasks.length)
      }}
    >
      <Plus />
      {stage === 1 ? 'Add system' : 'Add task'}
    </Button>
  )
  return (
    <div className="ob-tasks">
      {template && (
        <div className="line">
          <h3>Checklist</h3>
          <small>{tasks.length}</small>
          {add}
        </div>
      )}
      <ReorderList
        label={stages[stage] + (stage === 1 ? ' systems' : ' tasks')}
        items={tasks}
        itemLabel={taskName}
        itemKey={(_, i) => keys[i]}
        onMove={move}
      >
        {(task, i, handle) => {
          const open = i === expanded
          const Chevron = open ? ChevronDown : ChevronRight
          const name = taskName(task)
          const relative = !task.offset
            ? 'Start date'
            : Math.abs(task.offset) +
              (Math.abs(task.offset) === 1 ? ' day' : ' days') +
              (task.offset < 0 ? ' before start' : ' after start')
          const details = (
            <span data-done={task.done}>
              {name}
              <small>
                {owners.find((o) => o.value === task.owner)?.label} ·{' '}
                {task.access?.level && task.access.level + ' · '}
                {plan.start ? displayDay(due(plan, task)) : relative}
              </small>
            </span>
          )
          if (!change)
            return (
              <div className="ob-task-preview">
                {handle}
                {task.done && <Check aria-label="Completed" />}
                {details}
              </div>
            )
          return (
            <>
              <div className="line ob-task">
                {handle}
                {!template && (
                  <Checkbox
                    aria-label={'Complete ' + name}
                    checked={task.done}
                    onChange={() => patch(i, { done: !task.done })}
                  />
                )}
                <Button
                  className="line"
                  aria-expanded={open}
                  aria-label={'Edit ' + name}
                  onClick={() => expand(open ? -1 : i)}
                >
                  {task.access && <SystemIcon title={task.access.binding?.provider ?? task.title} />}
                  {details}
                  <Chevron className="end" />
                </Button>
              </div>
              {open && (
                <div className="ob-edit">
                  <Field className="em-field">
                    {stage === 1 ? 'System name' : 'Task name'}
                    <Input
                      required
                      autoFocus={!task.title}
                      maxLength={160}
                      value={task.title}
                      onChange={(e) => patch(i, { title: e.target.value })}
                    />
                  </Field>
                  {task.access && (
                    <AccessFields
                      template
                      access={task.access}
                      change={(fields) => patch(i, { access: { ...task.access!, ...fields } })}
                    />
                  )}
                  <div className="ob-pair">
                    <div className="em-field">
                      Owner
                      <Select
                        label="Task owner"
                        value={task.owner}
                        options={owners}
                        onChange={(owner) => patch(i, { owner })}
                      />
                    </div>
                    <Field className="em-field">
                      Days from start
                      <Input
                        type="number"
                        required
                        min={-365}
                        max={730}
                        value={Number.isFinite(task.offset) ? task.offset : ''}
                        onChange={(e) => patch(i, { offset: e.target.valueAsNumber })}
                      />
                    </Field>
                  </div>
                  <div className="line ob-line">
                    <small>Use a negative number for days before the start.</small>
                    <Button
                      variant="quiet"
                      disabled={tasks.length === 1}
                      aria-label={'Remove ' + name}
                      onClick={() => {
                        change(tasks.filter((_, n) => n !== i))
                        setKeys(keys.filter((_, n) => n !== i))
                        expand(-1)
                      }}
                    >
                      <Trash2 />
                      Remove
                    </Button>
                  </div>
                </div>
              )}
            </>
          )
        }}
      </ReorderList>
      {!template && add && <div className="line ob-task-tools">{add}</div>}
    </div>
  )
}
