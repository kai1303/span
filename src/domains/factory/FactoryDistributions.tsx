import { sessionAction } from './SessionAction'
import { useMemo, useState } from 'react'
import { SankeyChart, DottedBars, flowSelection, sankeyLayout, type RibbonPath } from '../../design-system'
import { MetricPanel } from './MetricPanel'
import { routeSummary } from './modelTraffic'
import { stages, type AgentRole } from './model'
import { compact, usage } from './metrics'
import { modelCalls, tokenAllocation } from './operationalMetrics'
import type { ChartProps } from './FactoryOperations'

export function ModelRouting({ rows, select, role }: ChartProps & { role?: AgentRole }) {
  const [selected, pin] = useState('')
  const calls = useMemo(() => modelCalls(rows).filter((c) => !role || role === c.role), [rows, role])
  const layout = useMemo(
    () =>
      sankeyLayout(
        calls.map(
          (c): RibbonPath => ({
            id: c.id,
            steps: [
              { id: c.stage, label: c.stage, order: stages.findIndex((s) => s.name === c.stage) },
              { id: c.model, label: c.model },
              { id: c.effort, label: c.effort },
            ],
          }),
        ),
      ),
    [calls],
  )
  const byId = useMemo(() => new Map(calls.map((c) => [c.id, c])), [calls])
  const match = flowSelection(layout, selected)
  const ids = new Set(match?.ids)
  const active = match ? calls.filter((c) => ids.has(c.id)) : calls
  const matchedRows = [...new Set(active.map((c) => c.row))]
  const known = active.flatMap((c) => (c.tokens != null && c.tokens >= 0 ? [c.tokens] : []))
  const partial =
    known.length !== active.length ||
    active.some((c) => c.complete === false) ||
    (!match && !!usage(rows, role).missing)
  return (
    <MetricPanel
      onKeyDown={(e) => {
        if (e.key === 'Escape') pin('')
      }}
      heading="Model routing"
    >
      {calls.length ? (
        <>
          <div className="line sf-wrap">
            <strong>{active.length} recorded calls</strong>
            <span>
              {known.length
                ? compact(known.reduce((a, b) => a + b, 0)) + ' tokens' + (partial ? ' · partial' : '')
                : 'Token usage unavailable'}
            </span>
            {match && sessionAction(select, match.label, matchedRows)}
          </div>
          <SankeyChart
            dotted
            label="Calls by stage, model and effort"
            headings={['Stage', 'Model', 'Reasoning']}
            layout={layout}
            describe={(ids) => {
              const preview = ids.map((id) => byId.get(id)!)
              return (
                ids.length +
                (ids.length === 1 ? ' call' : ' calls') +
                ' · ' +
                Math.round((1000 * ids.length) / calls.length) / 10 +
                '% of total · ' +
                routeSummary(preview)
              )
            }}
            selected={selected}
            onSelect={pin}
          />
          <small>Each path counts recorded calls. Token totals follow the selection.</small>
        </>
      ) : (
        <small>No model calls recorded.</small>
      )}
    </MetricPanel>
  )
}

export function StageTokens({ rows, select }: ChartProps) {
  const data = tokenAllocation(rows)
  const total = usage(rows)
  const visible = data.filter((d) => d.total != null)
  const incomplete = data
    .filter((d) => d.partial || d.total == null)
    .map((d) => d.label)
    .join(', ')
  const series = [
    { key: 'other', label: 'Other work', color: '#66c8ad' },
    { key: 'retry', label: 'Repeated work', color: '#dfaa68' },
    { key: 'unlinked', label: 'Unlinked', color: '#9299f5' },
  ].filter((s) => visible.some((d) => d.values[s.key as keyof typeof d.values] > 0))
  return (
    <MetricPanel
      heading={
        <div className="line sf-wrap">
          <h2>Tokens by stage</h2>
          {total.missing > 0 && <small>Partial token data</small>}
        </div>
      }
    >
      {total.value ? (
        <DottedBars
          label="Stage tokens"
          series={series}
          data={visible}
          renderSeriesSelection={(key) => {
            const matches = new Set(visible.flatMap((d) => [...d.sessions[key as keyof typeof d.sessions]]))
            return sessionAction(select, series.find((s) => s.key === key)!.label, [...matches])
          }}
          renderSelection={(i, key) => {
            const d = visible[i]
            const matches = d.sessions[key as keyof typeof d.sessions]
            return sessionAction(
              select,
              d.label + ' · ' + series.find((s) => s.key === key)?.label,
              [...matches],
              {
                role: d.role,
              },
            )
          }}
        />
      ) : (
        <small>{total.value === 0 ? 'No tokens consumed.' : 'Token usage unavailable.'}</small>
      )}
      <small>
        Repeated work counts tokens linked to a repeated stage.{' '}
        {incomplete && 'Incomplete or absent measurements for ' + incomplete + '.'}
      </small>
    </MetricPanel>
  )
}
