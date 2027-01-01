import { Pin } from 'lucide-react'
import { Button, HealthIndicator, Initials, Panel } from '../../../design-system'
import { Status } from '../../../design-system/WorkflowStatus'
import { shortDate } from '../../../collections/labels'
import { useRecordRows } from '../../../collections/useRecordRows'
import type { RecordItem } from '../../../workspace'
import {
  confidence,
  isOpen,
  lanes,
  overdueDays,
  rate,
  type Confidence,
  type CommitmentIndex,
} from './commitments'
import './rows.css'

type Props = {
  rows: RecordItem[]
  today: string
  index: CommitmentIndex
  selected?: string
  open: (item: RecordItem) => void
  inspect: (item: RecordItem, button: HTMLButtonElement) => void
  busy: boolean
  change: (item: RecordItem) => void
  board?: boolean
}

const colors = {
  Unassessed: 'var(--muted)',
  'On track': 'var(--positive)',
  'At risk': 'var(--warning)',
  Blocked: 'var(--negative)',
}
export function ConfidenceMark({ level }: { level: Confidence }) {
  return <HealthIndicator label={level} color={colors[level]} />
}

export function Deadline({ item, today }: { item: RecordItem; today: string }) {
  const days = overdueDays(item, today)
  const date = shortDate(item.target, today) || 'No deadline'
  return (
    <small
      className="dc-date"
      title={date}
      data-late={days > 0 || undefined}
      data-today={(isOpen(item) && item.target === today) || undefined}
    >
      {days ? days + 'd overdue' : date}
    </small>
  )
}

export function CommitmentRows({ rows, today, index, selected, open, inspect, busy, change, board }: Props) {
  const rowProps = useRecordRows()
  function row(item: RecordItem) {
    const { owner, project, stakeholders } = index.details.get(item.id)!
    const context = [project?.title, ...stakeholders.map((p) => p.title)].filter(Boolean).join(' · ')
    return (
      <div
        {...rowProps(item, (button) => inspect(item, button))}
        key={item.id}
        className="dc-row"
        inert={busy}
        draggable={board && !busy && isOpen(item)}
        onDragStart={(e) => e.dataTransfer.setData('application/x-workspace-commitment', item.id)}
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
          {context && (
            <small className="clip" title={context}>
              {context}
            </small>
          )}
        </Button>
        <span className="line dc-owner">
          {owner && <Initials name={owner.title} />}
          <span className="clip" title={owner?.title}>
            {owner?.title ?? 'Unassigned'}
          </span>
        </span>
        {!board && <ConfidenceMark level={confidence(item)} />}
        <Status item={item} change={change} busy={busy} />
        <Deadline item={item} today={today} />
      </div>
    )
  }
  if (!board)
    return (
      <div className="dc-view cm-rows">
        <div className="dc-list" data-record-group>
          <div className="dc-head">
            <span>Commitment</span>
            <span>Owner</span>
            <span>Confidence</span>
            <span>Status</span>
            <span>Due</span>
          </div>
          {rows.map(row)}
        </div>
      </div>
    )
  const { groups, closed } = lanes(rows)
  return (
    <div className="dc-view cm-rows">
      <div className="dc-board" data-record-group>
        {groups.map(({ level, items }) => (
          <Panel
            key={level}
            aria-label={level}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault()
              const id = e.dataTransfer.getData('application/x-workspace-commitment')
              const item = rows.find((r) => r.id === id)
              if (!busy && item && isOpen(item) && confidence(item) !== level) change(rate(item, level))
            }}
          >
            <div className="line">
              <ConfidenceMark level={level} />
              <small>{items.length}</small>
            </div>
            {items.map(row)}
          </Panel>
        ))}
      </div>
      {!!closed.length && (
        <Panel className="cm-closed" aria-label="Closed commitments">
          <h2>
            Closed <small>{closed.length}</small>
          </h2>
          <CommitmentRows {...{ today, index, selected, open, inspect, busy, change }} rows={closed} />
        </Panel>
      )}
    </div>
  )
}
