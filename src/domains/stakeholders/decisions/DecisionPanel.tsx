import { ArrowUpRight, Check, Pencil, Plus } from 'lucide-react'
import { Button, DetailsPane, HealthIndicator, Select } from '../../../design-system'
import { stageOptions } from '../../../design-system/WorkflowStatus'
import { shortDate } from '../../../collections/labels'
import type { RecordItem } from '../../../workspace'
import type { SummaryProps } from '../../contracts'
import { projectHealth, active } from '../../delivery/domain'
import { colors } from '../../delivery/colors'
import type { DecisionDetail } from './decisions'
import './decision-panel.css'

type Props = Pick<SummaryProps, 'open' | 'edit' | 'create' | 'today' | 'items'> & {
  item: RecordItem
  detail: DecisionDetail
  busy: boolean
  close: () => void
  change: (item: RecordItem) => void
}
export function DecisionPanel({
  item,
  detail,
  open,
  edit,
  create,
  today,
  items,
  close,
  busy,
  change,
}: Props) {
  const { owner, project, people, followUps } = detail
  const health = project && active(project) ? projectHealth(project, items, today) : undefined
  const linked = (record: RecordItem) => (
    <Button key={record.id} className="dc-link" data-record-link={record.id} onClick={() => open(record)}>
      {record.title}
    </Button>
  )
  const complete = () => change({ ...item, status: 'Completed' })
  return (
    <DetailsPane title={item.title} moveFocus locked={busy} onClose={close}>
      <div className="dc-details">
        <div className="line">
          <Button variant="quiet" disabled={busy} onClick={() => edit(item)}>
            <Pencil />
            Edit
          </Button>
          <Button variant="quiet" className="end" onClick={() => open(item)}>
            Open <ArrowUpRight />
          </Button>
        </div>
        {item.body && <p>{item.body}</p>}
        <div className="dc-properties">
          <small>Owner</small>
          {owner ? linked(owner) : <span>Unassigned</span>}
          <small>Status</small>
          <Select<typeof item.status>
            label="Status"
            disabled={busy}
            value={item.status}
            options={stageOptions}
            onChange={(status) => {
              if (status !== item.status) change({ ...item, status })
            }}
          />
          <small>Due</small>
          <span data-late={(active(item) && !!item.target && item.target < today) || undefined}>
            {shortDate(item.target, today) || 'No deadline'}
          </span>
          <small>Project</small>
          {project ? (
            <div>
              {linked(project)}
              {health ? (
                <HealthIndicator label={health} color={colors[health]} />
              ) : (
                <small>{project.status}</small>
              )}
            </div>
          ) : (
            <span>No project</span>
          )}
          {!!people.length && (
            <>
              <small>Participants</small>
              <div>{people.map(linked)}</div>
            </>
          )}
          {item.category && (
            <>
              <small>Process</small>
              <span>{item.category}</span>
            </>
          )}
        </div>
        {item.rationale && (
          <div>
            <h2>Outcome and rationale</h2>
            <p>{item.rationale}</p>
          </div>
        )}
        {active(item) && (
          <Button variant="primary" disabled={busy} onClick={complete}>
            <Check />
            Record outcome
          </Button>
        )}
        <div className="dc-tasks">
          <h2>
            Follow-up tasks <small>{followUps.length}</small>
          </h2>
          {followUps.map((task) => (
            <Button
              className="line dc-task"
              key={task.id}
              data-record-link={task.id}
              onClick={() => open(task)}
            >
              <span className="clip">{task.title}</span>
              <small className="end">
                {active(task) ? shortDate(task.target, today) || task.status : task.status}
              </small>
            </Button>
          ))}
          <Button
            variant="quiet"
            disabled={busy}
            onClick={() =>
              create('issue', { sourceId: item.id, projectId: item.projectId, people: item.people })
            }
          >
            <Plus />
            Add follow-up task
          </Button>
        </div>
      </div>
    </DetailsPane>
  )
}
