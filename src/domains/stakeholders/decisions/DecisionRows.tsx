import { Pin } from 'lucide-react'
import { Button, GroupHeader, groupedRows, Initials, Panel, type Dimension } from '../../../design-system'
import { dateKey } from '../../../design-system/dates'
import { shortDate } from '../../../collections/labels'
import { groupPreset } from '../../../collections/dimensions'
import { useRecordRows } from '../../../collections/useRecordRows'
import { Status } from '../../../design-system/WorkflowStatus'
import { stages, type RecordItem } from '../../../workspace'
import type { SummaryProps } from '../../contracts'
import type { DecisionIndex, Layout } from './decisions'
import './decision-rows.css'

type Props = Pick<SummaryProps, 'create' | 'today'> & {
  index: DecisionIndex
  rows: RecordItem[]
  layout: Layout
  selected?: string
  busy: boolean
  change: (item: RecordItem) => void
  open: (item: RecordItem) => void
  inspect: (item: RecordItem, button: HTMLButtonElement) => void
  grouping?: Dimension<RecordItem>
}

export function DecisionRows({
  rows,
  index,
  layout,
  today,
  create,
  selected,
  busy,
  change,
  open,
  inspect,
  grouping,
}: Props) {
  const rowProps = useRecordRows()
  const board = layout === 'Board'
  const log = layout === 'Decision log'
  function row(item: RecordItem) {
    const { owner, project } = index.details.get(item.id)!
    const active = item.status !== 'Completed' && item.status !== 'Canceled'
    const stamp = item.completedAt || item.updated
    const date = log ? (stamp ? dateKey(new Date(stamp)) : '') : item.target
    return (
      <div
        key={item.id}
        {...rowProps(item, (button) => inspect(item, button))}
        className="dc-row"
        inert={busy}
        draggable={board && !busy}
        onDragStart={(e) => e.dataTransfer.setData('application/x-workspace-decision', item.id)}
      >
        <Button
          data-row-title
          className="dc-identity"
          aria-expanded={selected === item.id}
          onClick={() => open(item)}
        >
          <span className="line">
            {item.pinned && <Pin />}
            <span className="clip" title={item.title}>
              {item.title}
            </span>
          </span>
          {project && (
            <small className="clip" title={project.title}>
              {project.title}
            </small>
          )}
        </Button>
        <span className="line dc-owner">
          {owner && <Initials name={owner.title} />}
          <span className="clip" title={owner?.title}>
            {owner?.title ?? 'Unassigned'}
          </span>
        </span>
        {!board && !log && <Status item={item} change={change} busy={busy} />}
        <small
          className="dc-date"
          data-late={(!log && active && !!date && date < today) || undefined}
          data-today={(!log && active && date === today) || undefined}
        >
          {log && !item.completedAt && stamp > 0 && 'Updated '}
          {shortDate(date, today) || (log ? 'Unknown' : '—')}
        </small>
        {log && <span className="dc-rationale">{item.rationale || item.body || 'No outcome recorded'}</span>}
      </div>
    )
  }
  if (board) {
    const lanes = stages.map((stage) => ({ stage, items: rows.filter((item) => item.status === stage) }))
    lanes.sort((a, b) => Number(!a.items.length) - Number(!b.items.length))
    return (
      <div className="dc-view">
        <div className="dc-board" data-record-group>
          {lanes.map(({ stage, items }) => (
            <Panel
              key={stage}
              aria-label={stage}
              data-empty={!items.length || undefined}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault()
                const id = e.dataTransfer.getData('application/x-workspace-decision')
                const item = rows.find((r) => r.id === id)
                if (!busy && item && item.status !== stage) change({ ...item, status: stage })
              }}
            >
              <div className="line">
                <Status stage={stage} />
                <small>{items.length}</small>
              </div>
              {items.map(row)}
            </Panel>
          ))}
        </div>
      </div>
    )
  }
  function list(items: RecordItem[]) {
    return (
      <div className="dc-list" data-log={log || undefined} data-record-group>
        <div className="dc-head">
          <span>Decision</span>
          <span>Owner</span>
          {!log && <span>Status</span>}
          <span>{log ? 'Recorded' : 'Due'}</span>
        </div>
        {items.map(row)}
      </div>
    )
  }
  return (
    <div className="dc-view">
      {!grouping || log
        ? list(rows)
        : groupedRows(rows, grouping).map((group) => (
            <GroupHeader
              key={group.value}
              title={group.title}
              count={group.rows.length}
              create={
                grouping.label === 'Title'
                  ? undefined
                  : () => create('decision', groupPreset(grouping.label, group.value, today))
              }
            >
              {list(group.rows)}
            </GroupHeader>
          ))}
    </div>
  )
}
