import { useMemo, useState } from 'react'
import { flowSelection, sankeyLayout, SankeyChart, Select } from '../../design-system'
import { Drilldown, useDrilldown } from './Drilldown'
import { priorityDelivery, priorityOptions } from './priorityDelivery'
import type { OverviewProps } from './Scorecard'
import type { RecordItem } from '../../workspace'

const percent = (n: number) => Number(n.toFixed(1)) + '%'

export function PriorityView({
  data,
  view,
  describe,
}: OverviewProps & { describe: (row: RecordItem) => string }) {
  const [period, setPeriod] = useState('current')
  const [filter, setFilter] = useState('all')
  const previous = period === 'previous'
  const { selection, select, close } = useDrilldown(period + ':' + filter)
  const { aligned, share, comparisonShare, paths, rows } = useMemo(
    () => priorityDelivery(data, filter, previous),
    [data, filter, previous],
  )
  const layout = useMemo(() => sankeyLayout(paths), [paths])
  const selected = flowSelection(layout, selection)
  const ids = new Set(selected?.ids)
  return (
    <>
      <div className="line ra-summary">
        <Select label="Task priority" options={priorityOptions} value={filter} onChange={setFilter} />
        <Select
          label="Priority period"
          options={[
            { value: 'current', label: 'Current period' },
            { value: 'previous', label: 'Previous period' },
          ]}
          value={period}
          onChange={setPeriod}
        />
        {share == null ? (
          <span>No completed tasks in this selection</span>
        ) : (
          <span className="line">
            <strong>{percent(share)}</strong>
            <span>
              {aligned} of {rows.length} on roadmap
            </span>
          </span>
        )}
        {comparisonShare != null && (
          <small>
            {percent(comparisonShare)} {previous ? 'current' : 'previous'}
          </small>
        )}
      </div>
      {!!rows.length && (
        <SankeyChart
          label="Delivery by priority"
          layout={layout}
          headings={['Project', 'Priority', 'Roadmap']}
          selected={selected?.key ?? ''}
          onSelect={select}
        />
      )}
      <Drilldown
        inline
        view={view}
        title={selected?.label}
        rows={rows.filter((row) => ids.has(row.id))}
        close={close}
        describe={(row) => (row.priority || 'No priority') + ' · ' + describe(row)}
      />
    </>
  )
}
