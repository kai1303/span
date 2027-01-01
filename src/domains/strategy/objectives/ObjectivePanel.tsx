import { ArrowUpRight, Pencil, Plus } from 'lucide-react'
import { Button, DetailsPane, TrendChart } from '../../../design-system'
import { Status, type StatusEdit } from '../../../design-system/WorkflowStatus'
import type { RecordItem } from '../../../workspace'
import type { SummaryProps } from '../../contracts'
import type { Detail } from './model'
import { Health, period, Progress, Results } from './Progress'
import { Actions, Projects, type RowProps } from './ObjectiveRows'

type Props = Pick<SummaryProps, 'open' | 'edit' | 'create' | 'today'> &
  StatusEdit & {
    item: RecordItem
    detail: Detail
    act: RowProps['act']
    close: () => void
  }
export function ObjectivePanel({ item, detail, open, edit, create, today, close, act, change, busy }: Props) {
  const { owner, health, metrics, keys, blockers, initiatives } = detail
  return (
    <DetailsPane title={item.title} moveFocus onClose={close}>
      <div className="dc-details ok-panel">
        <div className="line">
          <Button variant="quiet" onClick={() => edit(item)}>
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
          {owner ? (
            <Button className="dc-link" data-record-link={owner.id} onClick={() => open(owner)}>
              {owner.title}
            </Button>
          ) : (
            <span>Unassigned</span>
          )}
          <small>Period</small>
          <span>{period(item, today)}</span>
          <small>Status</small>
          <Status item={item} change={change} busy={busy} />
          <small>Health</small>
          <Health value={health} />
        </div>
        <Progress detail={detail} />
        <small>
          Each result counts equally. Up to 15 points below expected is at risk. A larger gap or a missed
          target date means behind.
        </small>
        <Results detail={detail} />
        <Actions {...{ item, act }} />
        <div className="ok-history">
          <h2>Check-in history</h2>
          {keys.map((key, i) =>
            key.history?.length ? (
              <TrendChart key={i} label={key.title} data={key.history} unit={key.unit} goal={key.goal} />
            ) : (
              <small key={i}>{key.title} · No check-ins yet</small>
            ),
          )}
        </div>
        <Projects {...{ detail, open }} />
        <Button variant="quiet" onClick={() => create('project', { objectiveId: item.id })}>
          <Plus />
          New linked project
        </Button>
        {!!blockers.length && (
          <div className="dc-tasks">
            <h2>Open risks &amp; dependencies</h2>
            {blockers.map((r) => (
              <Button className="line dc-task" key={r.id} data-record-link={r.id} onClick={() => open(r)}>
                <span>{r.title}</span>
                <small className="end">{r.health || 'Medium'}</small>
              </Button>
            ))}
          </div>
        )}
        {!!initiatives.length && (
          <div className="dc-tasks">
            <h2>Linked initiatives</h2>
            {initiatives.map((r) => (
              <Button className="dc-task" key={r.id} data-record-link={r.id} onClick={() => open(r)}>
                {r.title}
              </Button>
            ))}
          </div>
        )}
        {!!metrics.length && (
          <div className="dc-tasks">
            <h2>Linked metrics</h2>
            {metrics.map((metric) => (
              <Button
                key={metric.id}
                className="line dc-task"
                data-record-link={metric.id}
                onClick={() => open(metric)}
              >
                <span className="clip">{metric.title}</span>
                <small className="end">
                  {metric.value ?? '—'}
                  {metric.unit}
                </small>
              </Button>
            ))}
          </div>
        )}
      </div>
    </DetailsPane>
  )
}
