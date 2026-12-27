import { Button, Panel } from '../../../design-system'
import { Status } from '../../../design-system/WorkflowStatus'
import { useRecordRows } from '../../../collections/useRecordRows'
import type { RecordItem, Stage } from '../../../workspace'
import { Due, Owner, RiskName, Severity, type ViewProps } from './RiskCells'
import './risk-board.css'

const order: Stage[] = ['In Progress', 'Planned', 'Backlog', 'Completed', 'Canceled']
type Props = ViewProps & { change: (row: RecordItem) => void; busy: boolean }

export function RiskBoard({ rows, selected, today, open, inspect, change, busy }: Props) {
  const rowProps = useRecordRows()
  const lanes = order.map((stage) => ({ stage, cards: rows.filter((r) => r.item.status === stage) }))
  const populated = lanes.filter((l) => l.cards.length)
  const empty = lanes.filter((l) => !l.cards.length)
  return (
    <div className="rk-board" data-record-group>
      {[...populated, ...empty].map(({ stage, cards }) => (
        <Panel
          key={stage}
          aria-label={stage}
          data-empty={!cards.length || undefined}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault()
            const id = e.dataTransfer.getData('application/x-workspace-risk')
            const row = rows.find((r) => r.item.id === id)
            if (!busy && row && row.item.status !== stage) change({ ...row.item, status: stage })
          }}
        >
          <div className="line rk-column">
            <Status stage={stage} />
            <small>{cards.length}</small>
          </div>
          {cards.map((row) => (
            <Button
              className="rk-card"
              {...rowProps(row.item, (button) => inspect(row.item.id, button))}
              key={row.item.id}
              draggable={!busy}
              onDragStart={(e) => e.dataTransfer.setData('application/x-workspace-risk', row.item.id)}
              aria-expanded={selected === row.item.id}
              onClick={() => open(row.item)}
            >
              <span className="line">
                <Severity row={row} />
                <small>{row.dependency ? 'Dependency' : 'Risk'}</small>
              </span>
              <RiskName row={row} />
              <span className="line">
                <Owner row={row} />
                <Due {...{ row, today }} />
              </span>
            </Button>
          ))}
        </Panel>
      ))}
    </div>
  )
}
