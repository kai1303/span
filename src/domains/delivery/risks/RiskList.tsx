import { ArrowDown, ArrowUp } from 'lucide-react'
import { motion } from 'motion/react'
import { Button, useControlMotion } from '../../../design-system'
import { Status, type StatusEdit } from '../../../design-system/WorkflowStatus'
import { useRecordRows } from '../../../collections/useRecordRows'
import { columns, type Sort, type SortKey } from './riskFilters'
import { Due, Owner, RiskName, Severity, type ViewProps } from './RiskCells'
import './risk-list.css'

type Props = ViewProps & StatusEdit & { sort: Sort; order: (sort: Sort) => void }
export function RiskList({ rows, selected, today, open, inspect, sort, order, change, busy }: Props) {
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
        <motion.div
          className="rk-grid rk-row"
          key={row.item.id}
          {...props(row.item, (button) => inspect(row.item.id, button))}
          {...interactiveRow}
        >
          <Button data-row-title aria-expanded={selected === row.item.id} onClick={() => open(row.item)}>
            <RiskName row={row} />
          </Button>
          <Severity row={row} />
          <Owner row={row} />
          <Status item={row.item} change={change} busy={busy} />
          <Due {...{ row, today }} />
        </motion.div>
      ))}
    </div>
  )
}
