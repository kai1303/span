import { useRef, useState } from 'react'
import { motion } from 'motion/react'
import { Button, Input, Select, TextArea, DatePicker } from '../design-system/primitives'
import { useControlMotion } from '../design-system/motion'
import { TaskIcon } from '../design-system/TaskIcon'
import { IssueIcon } from '../design-system/detail/IssueIcon'
import { AttachButton } from '../design-system/detail/IssueTools'
import { TaskAttachments } from '../design-system/TaskAttachments'
import { TaskProperties, states } from '../design-system/TaskProperties'
import { draftItem, type RecordItem, type Stage } from '../workspace'

type Props = {
  parent: RecordItem
  items: RecordItem[]
  save: (row: RecordItem) => Promise<void>
  close: () => void
}
export function SubIssue({ parent, items, save, close }: Props) {
  const [task, set] = useState<RecordItem>(() => ({
    ...draftItem('issue', parent.team, parent.projectId),
    sourceId: parent.id,
    minutes: 30,
  }))
  const update = (patch: Partial<RecordItem>) => set((prev) => ({ ...prev, ...patch }))
  const { reveal } = useControlMotion()
  const [error, fail] = useState('')
  const [reading, read] = useState(false)
  const [pending, wait] = useState(false)
  const locked = useRef(false)
  async function submit() {
    if (locked.current || reading || !task.title.trim()) return
    locked.current = true
    wait(true)
    fail('')
    try {
      await save({ ...task, title: task.title.trim() })
      close()
    } catch (err) {
      fail((err as Error).message)
      locked.current = false
      wait(false)
    }
  }
  return (
    <motion.form
      {...reveal}
      className="it-child"
      aria-label="New sub-issue"
      onSubmit={(e) => {
        e.preventDefault()
        void submit()
      }}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing || e.defaultPrevented) return
        if (e.key === 'Escape') {
          e.preventDefault()
          e.stopPropagation()
          if (!pending) close()
        }
        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
          e.preventDefault()
          void submit()
        }
      }}
    >
      <div inert={pending}>
        <div className="line it-child-title">
          <Select<Stage>
            label="Status"
            value={task.status}
            options={states}
            onChange={(status) => update({ status })}
          />
          <Input
            autoFocus
            required
            variant="plain"
            maxLength={500}
            aria-label="Sub-issue title"
            placeholder="Issue title"
            value={task.title}
            onChange={(e) => update({ title: e.target.value })}
          />
        </div>
        <TextArea
          rows={1}
          aria-label="Sub-issue description"
          placeholder="Add description…"
          value={task.body}
          onChange={(e) => update({ body: e.target.value })}
        />
        <TaskAttachments
          files={task.attachments}
          remove={(i) => update({ attachments: task.attachments?.filter((_, j) => i !== j) })}
        />
        <div className="it-child-footer">
          <Button
            variant="pill"
            aria-label="Team task"
            aria-pressed={task.team}
            disabled={!!parent.projectId}
            onClick={() => update({ team: !task.team })}
          >
            <IssueIcon name="team" />
            {task.team ? 'Team' : 'Span'}
          </Button>
          <TaskProperties item={task} items={items} update={update} layout="child" />
          {!task.target && (
            <DatePicker
              icon={<TaskIcon name="more" />}
              label="Due date"
              value=""
              onChange={(target) => update({ target })}
            />
          )}
          <div className="line end">
            <AttachButton
              files={task.attachments}
              reading={read}
              change={(attachments) => update({ attachments })}
            />
            <Button variant="quiet" onClick={close}>
              Cancel
            </Button>
            <Button
              type="submit"
              variant={task.title.trim() ? 'primary' : 'pill'}
              disabled={reading || !task.title.trim()}
            >
              {pending ? 'Creating…' : 'Create'}
            </Button>
          </div>
        </div>
      </div>
      {error && <small role="alert">{error}</small>}
    </motion.form>
  )
}
