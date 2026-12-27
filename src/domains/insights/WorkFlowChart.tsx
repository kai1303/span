import { useMemo } from 'react'
import { Panel, SankeyChart, flowSelection, sankeyLayout } from '../../design-system'
import { Drilldown, useDrilldown } from './Drilldown'
import { duration } from './view'
import { workFlow } from './workFlow'
import type { InsightProps } from './Summary'

export function WorkFlowChart(props: InsightProps & { scope: ReadonlySet<string> }) {
  const { items, today, days, to, scope } = props
  const { selection, select, close } = useDrilldown(props.from + to)
  const { rows, completed, layout } = useMemo(() => {
    const { paths, rows, completed } = workFlow(items, today, days, to, scope)
    return { rows, completed, layout: sankeyLayout(paths) }
  }, [items, today, days, to, scope])
  const selected = flowSelection(layout, selection)
  const ids = new Set(selected?.ids)
  return (
    <Panel className="pane ins-panel">
      <div className="line ins-head">
        <h2>Work distribution</h2>
        <small className="end">
          {to === today && rows.length - completed + ' open now · '}
          {completed} completed in {duration(days)}
        </small>
      </div>
      {rows.length ? (
        <SankeyChart
          layout={layout}
          selected={selected?.key ?? ''}
          onSelect={select}
          label="Work by type, project and timing"
          headings={['Work type', 'Project', 'Timing']}
        />
      ) : (
        <small>
          {to === today ? 'No open work or completions in this period.' : 'No completions in this period.'}
        </small>
      )}
      <Drilldown
        view={props}
        title={selected?.label}
        rows={selected ? rows.filter((row) => ids.has(row.id)) : []}
        close={close}
        inline
      />
    </Panel>
  )
}
