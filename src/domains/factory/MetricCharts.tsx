import { sessionAction } from './SessionAction'
import { useState, useContext, useId, type ComponentProps, type ReactNode } from 'react'
import { motion } from 'motion/react'
import { ClipboardList, Code2, FlaskConical, GitPullRequest, ScanSearch } from 'lucide-react'
import { Button, useChartEmphasis, ProgressBar, DottedBars, ShaderDonut } from '../../design-system'
import { MetricPanel, RowPin } from './MetricPanel'
import { ProcessSankey } from '../../design-system/home/ProcessSankey'
import { processLayout } from '../../design-system/home/processFlow'
import { stages } from './model'
import {
  buckets,
  compact,
  duration,
  metricLabel,
  tokenShare,
  firstPass,
  firstResult,
  fraction,
  mean,
  deliveriesByMode,
  recordingCoverage,
  roles,
  summarize,
  usage,
  work,
  type SessionMetric,
} from './metrics'

import type { Focus } from './metricAnalysis'
export type Group = { label: string; ids: string[]; focus?: Focus }
type Props = { rows: SessionMetric[]; select: (label: string, rows: SessionMetric[], focus?: Focus) => void }
const green = '#66c8ad'
const blue = '#9299f5'
const orange = '#dfaa68'
const Row = motion.create(Button)
export function MetricRow({
  selection,
  ...props
}: ComponentProps<typeof Row> & { selection: () => ReactNode }) {
  const emphasis = useChartEmphasis(props.disabled)
  const id = useId()
  const group = useContext(RowPin)
  const active = group?.id === id && !props.disabled
  return (
    <>
      <Row
        {...props}
        {...emphasis}
        className={props.className + ' fm-pick'}
        aria-pressed={active}
        onClick={() => group?.pin(active ? '' : id)}
      />
      {active && selection()}
    </>
  )
}

export function metricBar(
  label: string,
  value: number | null,
  max = 100,
  color = blue,
  partial = false,
  display: string | null = metricLabel(value, 'count'),
) {
  if (value == null) return <small className="fm-unknown">No data</small>
  return (
    <span className="fm-meter" aria-hidden={display == null}>
      <ProgressBar
        revealOnView
        role="meter"
        label={label}
        color={color}
        value={max ? (100 * value) / max : 0}
        valueText={display ?? value.toLocaleString()}
      />
      {display != null && (
        <span className="fm-value" aria-hidden={!partial}>
          {display}
          {partial && <small> · partial</small>}
        </span>
      )}
    </span>
  )
}

const outcome = (r: SessionMetric) =>
  r.pr
    ? 'prs'
    : r.stage === 'approved'
      ? 'local'
      : r.stage === 'failed'
        ? 'failed'
        : r.stage === 'cancelled'
          ? 'cancelled'
          : ['specReview', 'review'].includes(r.stage) || r.timing?.waitingSince != null
            ? 'waiting'
            : 'active'
const results = [
  { key: 'prs', label: 'PR created', color: green },
  { key: 'local', label: 'Local delivery', color: '#7dbbed' },
  { key: 'waiting', label: 'Needs input', color: blue },
  { key: 'active', label: 'In progress', color: '#bad989' },
  { key: 'failed', label: 'Failed', color: orange },
  { key: 'cancelled', label: 'Cancelled', color: '#797c88' },
]
const mix = [
  { key: 'cached', label: 'Cached input', color: blue },
  { key: 'uncached', label: 'Uncached input', color: green },
  { key: 'output', label: 'Output', color: orange },
]

export function Activity({
  rows,
  select,
  now,
  days,
  tokens = false,
}: Props & {
  now: number
  days: number
  tokens?: boolean
}) {
  const groups = buckets(rows, now, days)
  const series = tokens ? mix : results.filter((s) => rows.some((r) => outcome(r) === s.key))
  const total = usage(rows)
  const range = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' })
  const data = groups.map(({ label, sessions, start, end }) => {
    const counts = usage(sessions).mix
    return {
      label,
      detail: range.formatRange(start, end - 1),
      values: Object.fromEntries(
        series.map(({ key }) => [
          key,
          tokens
            ? counts[key as 'cached' | 'uncached' | 'output']
            : sessions.filter((r) => outcome(r) === key).length,
        ]),
      ),
    }
  })
  const split = series.map((s) => ({ ...s, value: data.reduce((sum, d) => sum + d.values[s.key], 0) }))
  function show(key: string, group = rows, interval?: string) {
    const matches = group.filter((r) =>
      tokens ? usage([r]).mix[key as 'cached' | 'uncached' | 'output'] > 0 : outcome(r) === key,
    )
    return sessionAction(
      select,
      [series.find((s) => s.key === key)?.label, interval].filter(Boolean).join(' · '),
      matches,
    )
  }
  if (tokens && !total.mix.measured)
    return (
      <MetricPanel heading="Token consumption">
        <p>Input and output breakdowns are unavailable for these sessions.</p>
      </MetricPanel>
    )
  return (
    <div className="fm-charts">
      <MetricPanel heading={tokens ? 'Token consumption' : 'Delivery activity'}>
        <DottedBars
          key={days}
          label={tokens ? 'Tokens over time' : 'Sessions over time'}
          data={data}
          series={series}
          renderSelection={(index, key) => show(key, groups[index].sessions, data[index].detail)}
          renderSeriesSelection={(key) => show(key)}
        />
        <small className="fm-axis">
          <span>{days === 7 ? 'Daily' : days === 30 ? 'Every 3 days' : 'Weekly'} · By session start</span>
        </small>
      </MetricPanel>
      <MetricPanel heading={tokens ? 'Token mix' : 'Session outcomes'}>
        <ShaderDonut
          label={tokens ? 'Tokens' : 'Sessions'}
          data={split}
          renderSelection={(key) => show(key)}
        />
        <small>{tokens ? 'Based on complete token breakdowns' : 'Select an outcome to preview it'}</small>
      </MetricPanel>
    </div>
  )
}

export function StageEfficiency({ rows, select }: Props) {
  const total = usage(rows)
  const data = stages.map(({ name, color }, i) => {
    const role = roles[i]
    const matches = rows.filter(
      (r) => r.turns.some((t) => t.role === role) || r.usage.some((u) => u.role === role),
    )
    return {
      role,
      name,
      color,
      matches,
      ms: mean(matches.map((r) => work(r, role))),
      cost: usage(matches, role),
    }
  })
  const max = Math.max(...data.map((d) => d.ms ?? 0))
  return (
    <MetricPanel heading="Stage efficiency">
      <div>
        <div className="fm-stage fm-head">
          <span>Stage</span>
          <span>Avg. time</span>
          <span>Token share</span>
        </div>
        {data.map(({ role, name, color, matches, ms, cost }) => (
          <MetricRow
            variant="quiet"
            key={role}
            className="fm-stage"
            disabled={!matches.length}
            selection={() => sessionAction(select, name, matches, { role })}
          >
            <span>{name}</span>
            {metricBar(name + ' work', ms, max, color, false, duration(ms))}
            {cost.value === 0 && !cost.missing ? (
              <small>0 tokens</small>
            ) : (
              metricBar(
                name + ' tokens',
                cost.value,
                total.value ?? 0,
                color,
                !!cost.missing,
                tokenShare(cost.value, total.value),
              )
            )}
          </MetricRow>
        ))}
      </div>
      <small>Time compares stages with the slowest average. Token share uses all measured usage.</small>
    </MetricPanel>
  )
}

export function Quality({ rows, select }: Props) {
  const items = [
    { label: 'First-pass success', check: firstPass },
    { label: 'Tests passed on first try', check: (r: SessionMetric) => firstResult(r, 'testing') },
    { label: 'Review passed on first try', check: (r: SessionMetric) => firstResult(r, 'review') },
    { label: 'Recording coverage', check: recordingCoverage },
  ]
  return (
    <MetricPanel heading="Verification quality">
      <div>
        {items.map(({ label, check }) => {
          const { percent, total, passed } = fraction(rows.map(check))
          return (
            <MetricRow
              key={label}
              className="fm-rate"
              variant="quiet"
              disabled={!total}
              selection={() =>
                sessionAction(
                  select,
                  label,
                  rows.filter((r) => check(r) != null),
                )
              }
            >
              <span>{label}</span>
              {metricBar(label, percent, 100, green, false, passed + ' / ' + total + ' · ' + percent + '%')}
            </MetricRow>
          )
        })}
      </div>
      <small>
        Recording coverage counts sessions where all required recordings passed in the latest Testing run for
        the current patch. Sessions without a recording result are excluded.
      </small>
    </MetricPanel>
  )
}

export function Productivity({ rows, select }: Props) {
  const [selected, pin] = useState('')
  const traced = rows.filter((r) => r.turns.some((t) => !t.discussion && !t.testPlan))
  const layout = processLayout(
    stages.map((s) => ({ ...s, label: s.name })),
    traced.map((r) => ({
      id: r.id,
      source: 'Started',
      steps: stages
        .slice(1)
        .filter((_, i) => r.turns.some((t) => !t.testPlan && !t.discussion && t.role === roles[i + 1]))
        .map((s) => s.name),
      stop:
        r.stage === 'approved'
          ? undefined
          : {
              label:
                r.stage === 'failed'
                  ? 'Failed'
                  : r.stage === 'cancelled'
                    ? 'Cancelled'
                    : ['review', 'specReview'].includes(r.stage) || r.timing?.waitingSince != null
                      ? 'Waiting'
                      : 'Running',
              color: orange,
            },
    })),
  )
  const branch = layout.groups.find((g) => g.key === selected)
  return (
    <>
      <MetricPanel
        onKeyDown={(e) => {
          if (e.key === 'Escape') pin('')
        }}
        heading="Feature flow"
      >
        {traced.length > 0 && (
          <ProcessSankey
            dotted
            label="Sessions reaching each stage"
            layout={layout}
            selected={selected}
            icons={[<ClipboardList />, <Code2 />, <FlaskConical />, <ScanSearch />, <GitPullRequest />]}
            onSelect={pin}
          />
        )}
        {branch &&
          sessionAction(
            select,
            branch.label,
            rows.filter((r) => branch.ids.includes(r.id)),
          )}
        <small>
          {traced.length
            ? 'Only recorded stages appear. Ribbon width shows session volume.'
            : 'No stage history available.'}
        </small>
      </MetricPanel>
    </>
  )
}

export function Comparison({ rows, select }: Props) {
  const data = ['Auto', 'Always High', 'Other', 'Unknown']
    .map((name) => {
      const cohort = deliveriesByMode(rows, name)
      return {
        name,
        cohort,
        first: summarize(cohort).first.percent,
        avg: mean(cohort.map((r) => usage([r]).complete)),
        ms: mean(cohort.map((r) => work(r))),
      }
    })
    .filter((d) => d.cohort.length)
  return (
    <MetricPanel heading="Reasoning comparison">
      {!data.length ? (
        <p>Delivered sessions will appear here.</p>
      ) : (
        <div className="fm-scroll">
          <div className="fm-compare fm-head">
            <span>Mode</span>
            <span>Deliveries</span>
            <span>Avg. tokens</span>
            <span>Avg. work</span>
            <span>First pass</span>
          </div>
          {data.map(({ name, cohort, avg, ms, first }) => (
            <MetricRow
              className="fm-compare"
              variant="quiet"
              key={name}
              selection={() => sessionAction(select, name, cohort)}
            >
              <span>{name}</span>
              {metricBar('Deliveries', cohort.length, Math.max(...data.map((d) => d.cohort.length)))}
              {metricBar(
                'Avg. tokens',
                avg,
                Math.max(...data.map((d) => d.avg ?? 0)),
                orange,
                false,
                compact(avg),
              )}
              {metricBar(
                'Avg. work',
                ms,
                Math.max(...data.map((d) => d.ms ?? 0)),
                '#6dd9e1',
                false,
                duration(ms),
              )}
              {metricBar('First pass', first, 100, green, false, metricLabel(first, 'percent'))}
            </MetricRow>
          ))}
        </div>
      )}
      <small>
        Each column compares deliveries across modes. First pass shows the success rate. Task difficulty
        varies.
      </small>
    </MetricPanel>
  )
}
