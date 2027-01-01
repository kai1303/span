import { ArrowUpRight, Pencil } from 'lucide-react'
import { Button, DetailsPane, TrendChart } from '../../../design-system'
import { Status, type StatusEdit } from '../../../design-system/WorkflowStatus'
import type { RecordItem } from '../../../workspace'
import type { SummaryProps } from '../../contracts'
import { investmentReturn } from '../domain'
import { period } from '../objectives/Progress'
import { amount, money, percent, realized, type Portfolio } from './portfolio'

type Common = Pick<SummaryProps, 'open' | 'edit' | 'today'> & { index: Portfolio }
export function RecordPanel({
  item,
  index,
  today,
  open,
  edit,
  close,
  change,
  busy,
}: Common & StatusEdit & { item: RecordItem; close: () => void }) {
  const budget = item.kind === 'budget'
  function link(id?: string) {
    const r = index.links.get(id ?? '')
    return r ? (
      <Button className="dc-link" data-record-link={r.id} onClick={() => open(r)}>
        {r.title}
      </Button>
    ) : (
      <span>—</span>
    )
  }
  return (
    <DetailsPane title={item.title} moveFocus onClose={close}>
      <div className="dc-details">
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
          <small>Period</small>
          <span>{period(item, today)}</span>
          <small>Project</small>
          {link(item.projectId)}
          {budget ? (
            <>
              <small>Approved</small>
              <span>{money(item, item.goal)}</span>
              <small>Actual</small>
              <span>{money(item, item.value)}</span>
              <small>Remaining</small>
              <span>{money(item, item.goal! - item.value!)}</span>
            </>
          ) : (
            <>
              <small>Status</small>
              <Status item={item} change={change} busy={busy} />
              <small>Owner</small>
              {link(item.owner)}
              <small>Objective</small>
              {link(item.objectiveId)}
              <small>Effort</small>
              <span>{item.effortDays ? amount(item.effortDays) + ' person-days' : '—'}</span>
              <small>Est. cost</small>
              <span>{money(item, item.baseline)}</span>
              <small>Est. benefit</small>
              <span>{money(item, item.value)}</span>
              <small>Expected ROI</small>
              <span>{percent(investmentReturn(item))}</span>
              <small>Actual cost</small>
              <span>{money(item, item.actualCost)}</span>
              <small>Realized benefit</small>
              <span>{money(item, item.actualBenefit)}</span>
              <small>Realized ROI</small>
              <span>{percent(realized(item))}</span>
            </>
          )}
        </div>
        {budget && !!item.history?.length && (
          <TrendChart label={item.title} data={item.history} goal={item.goal} />
        )}
      </div>
    </DetailsPane>
  )
}
