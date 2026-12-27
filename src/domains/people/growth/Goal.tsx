import { useSaveStatus } from '../../../design-system/useSaveStatus'
import { Button, Checkbox, ProgressBar } from '../../../design-system/primitives'
import { useRecordRows } from '../../../collections/useRecordRows'
import { shortDate } from '../../../collections/labels'
import type { RecordItem } from '../../../workspace'
import { meetingBody } from '../meetingNotes'
import { goalState } from './goals'
import type { ViewProps } from './types'

export function Goal({ goal, drafts, today, edit, open }: ViewProps & { goal: RecordItem }) {
  const draft = drafts.forRecord(goal)
  const saveStatus = useSaveStatus(draft.persisting)
  const { topics, notes, percent, done } = goalState(draft.item)
  const rowProps = useRecordRows()
  function toggle(index: number) {
    const next = topics.map((t, i) => (i === index ? { ...t, done: !t.done } : t))
    draft.update({ body: meetingBody(next, notes, 'Milestones') })
    void draft.commit()
  }
  return (
    <div className="gp-goal">
      <div className="line">
        <Button className="gp-title" {...rowProps(goal)} onClick={() => open(goal)}>
          {goal.title}
        </Button>
        <Button
          className="end"
          variant="quiet"
          disabled={draft.saving || !!draft.error}
          onClick={() => edit(goal)}
        >
          Edit goal
        </Button>
      </div>
      <div className="line gp-meta">
        <small>{goal.status}</small>
        {goal.target && <small data-late={goal.target < today}>Due {shortDate(goal.target, today)}</small>}
        {percent !== undefined && (
          <div className="line end gp-progress">
            <ProgressBar label={goal.title} value={percent} />
            {percent}%
          </div>
        )}
      </div>
      {notes && <p>{notes}</p>}
      {topics.map((t, i) => (
        <div key={i} className="line oo-point">
          <Checkbox aria-label={t.title} checked={t.done} onChange={() => toggle(i)} />
          <span data-done={t.done}>{t.title}</span>
        </div>
      ))}
      {!!topics.length && (
        <small role="status">
          {done} of {topics.length} milestones complete{saveStatus && ' · ' + saveStatus}
        </small>
      )}
      {draft.error && (
        <div role="alert">
          {draft.error}
          <Button variant="quiet" onClick={() => void draft.commit()}>
            Retry
          </Button>
          <Button variant="quiet" onClick={draft.discard}>
            Discard
          </Button>
        </div>
      )}
    </div>
  )
}
