import { ArrowUpRight, CalendarPlus, Check, ChevronsUp, Pencil, Plus } from 'lucide-react'
import { Button, DependencyRow, DetailsPane, Select } from '../../../design-system'
import { shortDate } from '../../../collections/labels'
import { stageOptions } from '../../../design-system/WorkflowStatus'
import type { RecordItem } from '../../../workspace'
import type { SummaryProps } from '../../contracts'
import { escalation, followUp, type RiskRow } from './riskReview'
import { Due, Owner, Severity } from './RiskCells'
import './risk-panel.css'

type Props = Pick<SummaryProps, 'create' | 'edit' | 'open' | 'today'> & {
  row: RiskRow
  close: () => void
  busy: boolean
  change: (item: RecordItem) => void
}
export function RiskPanel({ row, create, edit, open, today, close, busy, change }: Props) {
  const { item, review, owner, project, upstream, followUps } = row
  const next = escalation(row)
  const reviewDate = review?.target
  return (
    <DetailsPane title={item.title} moveFocus onClose={close} locked={busy}>
      <div className="rk-details">
        <div className="line">
          <Severity row={row} />
          <small>{row.dependency ? 'Dependency' : 'Risk'}</small>
          <Button variant="quiet" className="end" disabled={busy} onClick={() => open(item)}>
            Open <ArrowUpRight />
          </Button>
        </div>
        <div className="rk-props">
          <small>Owner</small>
          {owner ? (
            <Button className="rk-ref" data-record-link={owner.id} onClick={() => open(owner)}>
              <Owner row={row} />
            </Button>
          ) : (
            <span>Unassigned</span>
          )}
          <small>Due</small>
          <Due {...{ row, today }} />
          <small>Status</small>
          <Select<typeof item.status>
            label="Status"
            disabled={busy}
            options={stageOptions}
            value={item.status}
            onChange={(status) => change({ ...item, status })}
          />
          <small>Next review</small>
          {review ? (
            <Button className="rk-ref" onClick={() => edit(review)}>
              {reviewDate ? shortDate(reviewDate, today) : 'Set date'}
            </Button>
          ) : (
            <Button variant="quiet" disabled={busy} onClick={() => create('issue', followUp(item, true))}>
              <CalendarPlus />
              Schedule
            </Button>
          )}
        </div>
        <div className="rk-impact">
          <h2>Impact</h2>
          {upstream && row.open && (
            <DependencyRow direction="upstream" title={upstream.title} onOpen={() => open(upstream)} />
          )}
          {row.dependency && !upstream && <small>{row.source}</small>}
          {project && row.dependency && row.open ? (
            <DependencyRow direction="downstream" title={project.title} onOpen={() => open(project)} />
          ) : project ? (
            <Button className="rk-ref" data-record-link={project.id} onClick={() => open(project)}>
              {row.relation} {project.title}
            </Button>
          ) : (
            <small>No project assigned</small>
          )}
          {!row.open && upstream?.status === 'Completed' && <small>Upstream project completed</small>}
        </div>
        <div className="rk-mitigation">
          <div className="line">
            <h2>Mitigation</h2>
            <Button variant="quiet" className="end" onClick={() => edit(item)} disabled={busy}>
              <Pencil />
              Edit
            </Button>
          </div>
          <p>{item.body || 'No mitigation recorded.'}</p>
          {followUps
            .filter((task) => task.id !== review?.id)
            .map((task) => (
              <Button
                key={task.id}
                className="line rk-task"
                data-record-link={task.id}
                onClick={() => open(task)}
              >
                <span className="clip">{task.title}</span>
                <small className="end">{shortDate(task.target, today)}</small>
              </Button>
            ))}
          <Button variant="quiet" disabled={busy} onClick={() => create('issue', followUp(item))}>
            <Plus />
            Add follow-up
          </Button>
        </div>
        <div className="line rk-actions">
          {next && (
            <Button variant="pill" disabled={busy} onClick={() => change({ ...item, health: next })}>
              <ChevronsUp />
              Escalate to {next}
            </Button>
          )}
          {item.status !== 'Completed' && item.status !== 'Canceled' && (
            <Button
              variant="primary"
              disabled={busy}
              onClick={() => change({ ...item, status: 'Completed' })}
            >
              <Check />
              Resolve
            </Button>
          )}
        </div>
      </div>
    </DetailsPane>
  )
}
