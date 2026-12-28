import { useState } from 'react'
import { Button, DataTable, Modal, MotionButton, Notice, toast } from '../design-system/primitives'
import { useControlMotion } from '../design-system/motion'
import { identifier } from '../editor/identifier'
import type { TaskUpdate } from './agentTaskUpdate'

export function TaskUpdateReview({
  review,
  revision,
  save,
  close,
}: {
  review: TaskUpdate
  revision?: number
  save: (review: TaskUpdate) => Promise<void>
  close: () => void
}) {
  const { task, changes } = review
  const name = task.kind === 'issue' ? 'Task' : 'Record'
  const { interactive } = useControlMotion()
  const [pending, wait] = useState(false)
  const [error, fail] = useState('')
  const stale = revision !== review.revision && !pending
  async function confirm() {
    if (pending || stale) return
    wait(true)
    fail('')
    try {
      await save(review)
      close()
      toast.success(name + ' updated')
    } catch (e) {
      fail((e as Error).message)
      wait(false)
    }
  }
  return (
    <Modal
      title={'Review ' + name.toLowerCase() + ' changes'}
      size="compact"
      busy={pending}
      onClose={close}
      footer={
        <>
          <Button variant="quiet" data-initial disabled={pending} onClick={close}>
            Cancel
          </Button>
          <MotionButton variant="primary" {...interactive} disabled={pending || stale} onClick={confirm}>
            {pending ? 'Saving…' : 'Save changes'}
          </MotionButton>
        </>
      }
    >
      <div className="task-update-review">
        <div>
          <small>{identifier(task)}</small>
          <div>{task.title}</div>
        </div>
        <DataTable label={name + ' changes'} columns={['Field', 'Current', 'Proposed']}>
          {changes.map(({ label, before, after }) => (
            <tr key={label}>
              <th scope="row">{label}</th>
              <td data-label="Current">{before}</td>
              <td data-label="Proposed">{after}</td>
            </tr>
          ))}
        </DataTable>
        {(stale || error) && (
          <Notice role="alert">{stale ? 'Workspace changed. Ask for a fresh preview.' : error}</Notice>
        )}
      </div>
    </Modal>
  )
}
