import { useState } from 'react'
import { Button, Panel, Select } from '../../../design-system'
import { Status, type StatusEdit } from '../../../design-system/WorkflowStatus'
import { useRecordRows } from '../../../collections/useRecordRows'
import type { RecordItem } from '../../../workspace'
import type { SummaryProps } from '../../contracts'
import { investmentReturn } from '../domain'
import { period } from '../objectives/Progress'
import { money, percent, type Portfolio } from './portfolio'

type Common = Pick<SummaryProps, 'open' | 'edit' | 'today'> & { index: Portfolio }
type Props = Common &
  StatusEdit & {
    items: RecordItem[]
    selected?: string
    inspect: (row: RecordItem, source: HTMLButtonElement) => void
  }
export function Records({ items, selected, open, inspect, index, today, change, busy }: Props) {
  const [sort, order] = useState('Default')
  const rowProps = useRecordRows()
  const budget = items[0].kind === 'budget'
  const options = budget
    ? ['Default', 'Target date', 'Title']
    : ['Default', 'Highest ROI', 'Target date', 'Title']
  const rows = [...items].sort((a, b) => {
    if (sort === 'Highest ROI') return (investmentReturn(b) ?? -Infinity) - (investmentReturn(a) ?? -Infinity)
    if (sort === 'Title') return a.title.localeCompare(b.title)
    return sort === 'Target date' ? (a.target || 'z').localeCompare(b.target || 'z') : 0
  })
  return (
    <Panel className="pane st-table">
      <div className="st-columns">
        <span>{budget ? 'Allocation' : 'Initiative'}</span>
        <span>{budget ? 'Type' : 'Objective'}</span>
        <span>{budget ? 'Approved' : 'Est. cost'}</span>
        <span>{budget ? 'Actual' : 'ROI'}</span>
        <Select<string>
          label="Sort records"
          value={sort}
          onChange={order}
          options={options.map((value) => ({ value, label: value === 'Default' ? 'Sort' : value }))}
        />
      </div>
      {rows.map((row) => {
        const objective = index.links.get(row.objectiveId ?? '')
        const owner = index.links.get(row.owner ?? '')
        const roi = investmentReturn(row)
        const remaining = (row.goal ?? 0) - (row.value ?? 0)
        return (
          <div key={row.id} className="st-columns" {...rowProps(row, (button) => inspect(row, button))}>
            <Button
              className="st-name"
              data-row-title
              aria-expanded={selected === row.id}
              onClick={() => open(row)}
            >
              <span className="clip">{row.title}</span>
              <small className="clip">
                {!budget && (owner?.title ?? 'Unassigned') + ' · '}
                {period(row, today)}
              </small>
            </Button>
            <span className="clip" title={objective?.title}>
              {budget ? row.category || 'Spend' : objective?.title || 'No objective'}
            </span>
            <span>{money(row, budget ? row.goal : row.baseline)}</span>
            <span data-loss={!budget && roi != null && roi < 0} data-gain={!budget && roi != null && roi > 0}>
              {budget ? money(row, row.value) : percent(roi)}
            </span>
            {budget ? (
              <small>
                {row.status === 'Canceled'
                  ? 'Canceled'
                  : money(row, Math.abs(remaining)) + (remaining < 0 ? ' over' : ' left')}
              </small>
            ) : (
              <Status item={row} change={change} busy={busy} />
            )}
          </div>
        )
      })}
    </Panel>
  )
}
