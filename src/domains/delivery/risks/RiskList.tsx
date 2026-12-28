import { ArrowDown, ArrowUp } from 'lucide-react'
import { Button, MotionButton, useControlMotion } from '../../../design-system'
import { Status } from '../../../design-system/WorkflowStatus'
import { useRecordRows } from '../../../collections/useRecordRows'
import { columns, type Sort, type SortKey } from './riskFilters'
import { Due, Owner, RiskName, Severity, type ViewProps } from './RiskCells'
import './risk-list.css'

type Props = ViewProps & { sort: Sort; order: (sort: Sort) => void }
export function RiskList({ rows, selected, today, open, inspect, sort, order }: Props) {
  const props = useRecordRows()
  const { interactiveRow } = useControlMotion()
  return (
    <div className="rk-list" data-record-group>
      <div className="rk-grid rk-head">
        {(Object.keys(columns) as SortKey[]).map((key) => {
          const sorted = key === sort.key
          const Icon = sort.descending ? ArrowDown : ArrowUp
          return (
            <Button
              key={key}
              aria-pressed={sorted}
              aria-label={
                'Sort by ' + columns[key] + (sorted ? (sort.descending ? ', descending' : ', ascending') : '')
              }
              onClick={() => order({ key, descending: sorted ? !sort.descending : key === 'severity' })}
            >
              {columns[key]} {sorted && <Icon />}
            </Button>
          )
        })}
      </div>
      {rows.map((row) => (
        <MotionButton
          className="rk-grid rk-row"
          key={row.item.id}
          {...props(row.item, (button) => inspect(row.item.id, button))}
          aria-expanded={selected === row.item.id}
          {...interactiveRow}
          onClick={() => open(row.item)}
        >
          <RiskName row={row} />
          <Severity row={row} />
          <Owner row={row} />
          <Status stage={row.item.status} />
          <Due {...{ row, today }} />
        </MotionButton>
      ))}
    </div>
  )
}
