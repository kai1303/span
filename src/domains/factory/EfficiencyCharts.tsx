import { useState } from 'react'
import { AreaChart, BubbleChart, Field, Input, ShaderDonut } from '../../design-system'
import type { Cut } from '../../design-system/IllosDayPlot'
import type { ChartProps, PeriodProps } from './FactoryOperations'
import { MetricPanel } from './MetricPanel'
import { sessionAction } from './SessionAction'
import { modelPoint, prCost, utilization } from './efficiency'
import { buckets, compact, duration } from './metrics'
import type { modelRanking } from './modelTrends'

const dollars = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  maximumFractionDigits: 2,
})
const shortDate = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' })
function dateRange(groups: ReturnType<typeof buckets>) {
  const end = shortDate.format(groups.at(-1)!.end - 1)
  return groups[0].label === end ? end : groups[0].label + ' – ' + end
}
export function PrCost({
  rows,
  days,
  now,
  select,
  rate,
  setRate,
}: PeriodProps & { rate: string; setRate: (rate: string) => void }) {
  const [cut, pick] = useState<Cut>(null)
  const [hover, point] = useState<number | null>(null)
  const groups = buckets(rows, now, days)
  const values = groups.map((g) => prCost(g.sessions).average)
  const selected = cut ? groups.slice(Math.min(...cut), Math.max(...cut) + 1) : groups
  const shown = !cut && hover != null && groups[hover] ? [groups[hover]] : selected
  const { average, samples, eligible } = prCost(shown.flatMap((s) => s.sessions))
  const range = dateRange(shown)
  const estimate = average == null ? null : (average * Number(rate)) / 1e6
  return (
    <MetricPanel
      heading="Cost per successful PR"
      onKeyDown={(e) => {
        if (e.key === 'Escape') pick(null)
      }}
    >
      <div className="line sf-wrap fm-pr-cost">
        <div role="status">
          <strong>{compact(average)}</strong> tokens per PR
          {estimate != null && Number.isFinite(estimate) && Number(rate) > 0 && (
            <span> · Est. {dollars.format(estimate)} per PR</span>
          )}
          <div>
            <small>
              {range} · {samples.length} of {eligible} PRs with complete usage
            </small>
          </div>
        </div>
        <Field className="line">
          USD per 1M tokens
          <Input
            type="number"
            step="any"
            min="0"
            value={rate}
            onChange={(e) => setRate(e.currentTarget.value)}
            placeholder="Optional"
          />
        </Field>
      </div>
      {values.some((v) => v != null) ? (
        <AreaChart
          controlled
          exactDays
          pinDay
          values={values}
          mark={compact}
          name={(i) => groups[i].label}
          cut={cut}
          onCut={pick}
          here={hover}
          onHere={point}
          label="Average tokens per successful PR"
          interval={days === 90 ? 'week start' : days === 30 ? '3-day period' : 'day'}
          says={range + ' · ' + compact(average) + ' tokens per PR'}
        />
      ) : (
        <small>No PRs with complete usage in this period.</small>
      )}
      {cut &&
        sessionAction(
          select,
          'Cost per PR · ' + dateRange(selected),
          prCost(selected.flatMap((g) => g.sessions)).samples.map((s) => s.row),
        )}
      <small>
        Grouped by session start. Includes retries. Enter a blended rate for an estimate. Actual billing may
        differ.
      </small>
    </MetricPanel>
  )
}

export function AgentUtilization({ rows, select }: ChartProps) {
  const result = utilization(rows)
  return (
    <MetricPanel heading="Agent utilization">
      {result.active != null ? (
        <>
          <div>
            <strong>{result.active}% active</strong> · {result.count} of {result.eligible} delivered sessions
            with complete timing
          </div>
          <ShaderDonut
            label="Elapsed"
            formatValue={duration}
            data={result.data}
            renderSelection={(key) => {
              const part = result.data.find((d) => d.key === key)!
              return sessionAction(select, part.label, part.rows)
            }}
          />
          <small>
            Share of elapsed time spent running agents or checks, including retries. Concurrent work counts
            once. Other time includes setup and unmeasured gaps.
          </small>
        </>
      ) : (
        <small>No delivered sessions with complete timing.</small>
      )}
    </MetricPanel>
  )
}

type ComparisonProps = ChartProps & { stage: string; items: ReturnType<typeof modelRanking> }
export function ModelEfficiency({ stage, items, select }: Omit<ComparisonProps, 'rows'>) {
  const [pin, choose] = useState('')
  const [preview, inspect] = useState('')
  const [focus, focusModel] = useState('')

  const points = items
    .flatMap(({ name, group }) => {
      const value = modelPoint(group)
      return value ? [{ ...value, name }] : []
    })
    .sort((a, b) => a.tokens - b.tokens)
  const selected = points.find((p) => p.name === pin)
  const markers = points.map((p) => ({
    text: p.success + '% · ' + compact(p.tokens),
    selected: p === selected,
    lit: (preview || focus || pin) === p.name,
    detail:
      duration(p.ms) +
      ' · ' +
      p.rows.length.toLocaleString('en-US') +
      (p.rows.length === 1 ? ' session' : ' sessions'),
    color: p.success >= 90 ? '#39d6ba' : p.success >= 75 ? '#a198ef' : '#dfaa68',
    description: [
      p.name,
      Math.round(p.tokens).toLocaleString('en-US') + ' tokens',
      duration(p.ms),
      p.success + '% passed',
      p.rows.length + (p.rows.length === 1 ? ' session' : ' sessions'),
    ].join(' · '),
    preview: (on: boolean, source?: 'keyboard') => {
      if (source === 'keyboard') {
        if (on) inspect('')
        focusModel(on ? p.name : '')
      } else inspect(on ? p.name : '')
    },
    choose: () => choose(pin === p.name ? '' : p.name),
  }))
  return (
    <MetricPanel
      heading={'Model efficiency · ' + stage}
      onKeyDown={(e) => {
        if (e.key === 'Escape') choose('')
      }}
    >
      {points.length ? (
        <>
          <small>Top left means higher pass rates with fewer tokens. Smaller circles mean faster runs.</small>
          <BubbleChart
            directLabels
            percent
            label="Tokens, time and review pass rate"
            xLabel="Average tokens"
            yLabel="Pass rate"
            sizeLabel="Average run time"
            data={points.map((p) => ({ label: p.name, x: Math.round(p.tokens), y: p.success, size: p.ms }))}
            markers={markers}
          />
          {selected && sessionAction(select, stage + ' · ' + selected.name, selected.rows)}
          <small>
            Grouped by the first {stage} model. Includes retries and recovered reviews. Only complete
            measurements count.
          </small>
        </>
      ) : (
        <small>No model has complete measurements and a known outcome.</small>
      )}
    </MetricPanel>
  )
}
