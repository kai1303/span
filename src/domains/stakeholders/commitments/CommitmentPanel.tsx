import { ArrowUpRight, CalendarDays, Check, Pencil, Plus } from 'lucide-react'
import { Button, DetailsPane, HealthIndicator, Select } from '../../../design-system'
import { stageOptions } from '../../../design-system/WorkflowStatus'
import { shortDate } from '../../../collections/labels'
import type { RecordItem } from '../../../workspace'
import type { SummaryProps } from '../../contracts'
import { active, projectHealth } from '../../delivery/domain'
import { colors } from '../../delivery/colors'
import { confidence, isOpen, levels, rate, type Confidence, type Detail } from './commitments'
import { Deadline } from './CommitmentRows'

type Props = Pick<SummaryProps, 'open' | 'edit' | 'create' | 'today' | 'items'> & {
  item: RecordItem
  detail: Detail
  busy: boolean
  close: () => void
  change: (item: RecordItem) => void
  reschedule: () => void
}
export function CommitmentPanel({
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
  reschedule,
}: Props) {
  const { owner, project, stakeholders, participants, followUps } = detail
  const health = project && active(project) ? projectHealth(project, items, today) : undefined
  const people = items
    .filter((r) => r.kind === 'person' || r.kind === 'stakeholder')
    .sort((a, b) => a.title.localeCompare(b.title))
  function link(record: RecordItem) {
    return (
      <Button key={record.id} className="dc-link" data-record-link={record.id} onClick={() => open(record)}>
        {record.title}
      </Button>
    )
  }
  return (
    <DetailsPane title={item.title} moveFocus locked={busy} onClose={close}>
      <div className="dc-details">
        <div className="line">
          <Button variant="quiet" disabled={busy} onClick={() => edit(item)}>
            <Pencil />
            Edit
          </Button>
          <Button variant="quiet" className="end" onClick={() => open(item)}>
            <ArrowUpRight />
            Open
          </Button>
        </div>
        {item.body && <p>{item.body}</p>}
        <div className="dc-properties">
          <small>Owner</small>
          <Select<string>
            label="Owner"
            disabled={busy}
            value={owner?.id ?? ''}
            options={[
              { label: 'Unassigned', value: '' },
              ...people.map((p) => ({ label: p.title, value: p.id })),
            ]}
            onChange={(id) => {
              if (id !== (item.owner ?? '')) change({ ...item, owner: id || undefined })
            }}
          />
          <small>Stakeholders</small>
          {stakeholders.length ? <div>{stakeholders.map(link)}</div> : <span>None linked</span>}
          {!!participants.length && (
            <>
              <small>Participants</small>
              <div>{participants.map(link)}</div>
            </>
          )}
          <small>Project</small>
          {project ? (
            <div>
              {link(project)}
              {health ? (
                <HealthIndicator label={health} color={colors[health]} />
              ) : (
                <small>{project.status}</small>
              )}
            </div>
          ) : (
            <span>No project</span>
          )}
          <small>Due</small>
          <div>
            <Deadline item={item} today={today} />
            {isOpen(item) && item.target && item.target < today && (
              <small>{shortDate(item.target, today)}</small>
            )}
          </div>
          <small>Status</small>
          <Select<typeof item.status>
            label="Status"
            value={item.status}
            disabled={busy}
            options={stageOptions}
            onChange={(status) => {
              if (status !== item.status) change({ ...item, status })
            }}
          />
          <small>Confidence</small>
          <Select<Confidence>
            label="Delivery confidence"
            disabled={busy}
            value={confidence(item)}
            options={levels.map((value) => ({ label: value, value }))}
            onChange={(level) => {
              if (level !== confidence(item)) change(rate(item, level))
            }}
          />
        </div>
        {isOpen(item) && (
          <div className="line cm-actions">
            <Button variant="pill" disabled={busy} onClick={reschedule}>
              <CalendarDays />
              {item.target ? 'Reschedule' : 'Set deadline'}
            </Button>
            <Button
              variant="primary"
              disabled={busy}
              onClick={() => change({ ...item, status: 'Completed' })}
            >
              <Check />
              Mark delivered
            </Button>
          </div>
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
