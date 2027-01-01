import { Plus } from 'lucide-react'
import { Button } from '../design-system/primitives'
import { EditableRecordList } from '../collections/RecordList'
import { related } from '../domains/workspace/domain'
import type { DetailProps } from '../domains/contracts'
import { AddRelated } from './DetailActions'

export function Relations(props: DetailProps & { save: (row: DetailProps['item']) => Promise<void> }) {
  const { item, items, create, open, today } = props
  const linked = items.filter((r) => related(r, item))
  const child = (r: DetailProps['item']) => r.kind === 'issue' && r.sourceId === item.id
  const children = linked.filter(child)
  const others = linked.filter(
    (r) =>
      !child(r) &&
      !(item.kind === 'project' && r.projectId === item.id && ['document', 'link'].includes(r.kind)),
  )
  const task = () =>
    create('issue', {
      sourceId: item.id,
      projectId: item.kind === 'project' ? item.id : item.projectId,
      people: ['person', 'stakeholder'].includes(item.kind) ? [item.id] : item.people,
    })
  const list = { items, open, today, save: props.save }
  return (
    <div className="ed-links">
      <div className="line ed-related">
        <Button variant="quiet" onClick={task}>
          <Plus />
          {item.kind === 'issue' ? 'Add subtasks' : 'Add follow-up task'}
        </Button>
        <AddRelated {...props} />
      </div>
      {!!children.length && <EditableRecordList rows={children} {...list} />}
      {!!others.length && (
        <>
          <h2>
            Related <small>{others.length}</small>
          </h2>
          <EditableRecordList rows={others} {...list} />
        </>
      )}
    </div>
  )
}
