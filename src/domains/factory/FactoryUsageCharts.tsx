import { SessionHeader, sessionAction } from './SessionAction'
import { motion } from 'motion/react'
import { useMemo, useState, type ReactNode } from 'react'
import { useControlMotion, AreaChart, Button, Switcher } from '../../design-system'
import { MetricPanel } from './MetricPanel'
import { parseDay } from '../../design-system/dates'
import type { Cut } from '../../design-system/IllosDayPlot'
import { FactoryTokenUsage } from './FactoryTokenUsage'
import { OverviewPlot } from './OverviewPlot'
import { usageTrends } from './dailyMetrics'
import { duration, type SessionMetric } from './metrics'
import { sessionTrend } from './sessionTrends'
import type { modelUsage } from './modelTrends'
import './usageCharts.css'

const shortDate = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' })
const tick = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 })
const captions = {
  Tokens: 'Total tokens',
  Calls: 'Recorded calls',
  Time: 'Total stage time',
  'Token consumption': 'Total tokens',
  'Rework time': 'Total repeated work',
  'Cycle time': 'Average time to PR',
  'Decision wait': 'Average decision wait',
  'Queue wait': 'Average queue wait',
  'Cached input': 'Share of input tokens',
  'First pass': 'Share without repairs',
}
const empty = {
  Tokens: 'No measured tokens',
  Calls: 'No recorded calls',
  Time: 'No measured time',
  'Token consumption': 'No dated token measurements',
  'Rework time': 'No repeated stages',
  'Cycle time': 'No PRs with measured cycle time',
  'Decision wait': 'No measured decision waits',
  'Queue wait': 'No measured queue waits',
  'Cached input': 'No measured input tokens',
  'First pass': 'No sessions with a passed review',
}

type Props = {
  rows: SessionMetric[]
  now: number
  days: number
  repo: string
  select: (label: string, sessions: SessionMetric[]) => void
}

// A date index belongs to one window. Keep chart preferences when the window moves.
function useDateSelection(start: string) {
  const [from, setFrom] = useState(start)
  const [cut, pick] = useState<Cut>(null)
  const [hover, point] = useState<number | null>(null)
  if (from !== start) {
    setFrom(start)
    pick(null)
    point(null)
    return { cut: null, pick, hover: null, point }
  }
  return { cut, pick, hover, point }
}

export function FactoryUsageCharts({ rows, now, days, repo, select }: Props) {
  const [tokens, rework, cycle] = useMemo(() => usageTrends(rows, now, days, repo), [rows, now, days, repo])
  const { cut, pick, hover, point } = useDateSelection(tokens.current.dates[0])
  const controls = { cut, pick, hover, point, select }
  return (
    <>
      <FactoryTokenUsage trend={tokens} {...controls} />
      <MetricPanel heading="Time efficiency">
        <OverviewPlot trends={[rework, cycle]} {...controls} />
      </MetricPanel>
    </>
  )
}

const waits = ['Decisions', 'Queue'] as const
export function SessionTrend({
  rows,
  prior,
  now,
  days,
  select,
  kind,
}: Omit<Props, 'repo'> & {
  prior: SessionMetric[]
  kind: 'wait' | 'cache' | 'quality'
}) {
  const [wait, choose] = useState<(typeof waits)[number]>('Decisions')
  const title = { wait: 'Wait time', cache: 'Input cache reuse', quality: 'First-pass success over time' }[
    kind
  ]
  const measure =
    kind === 'cache'
      ? 'Cached input'
      : kind === 'quality'
        ? 'First pass'
        : wait === 'Queue'
          ? 'Queue wait'
          : 'Decision wait'
  const trend = sessionTrend(measure, rows, prior, now, days)
  return (
    <TrendCharts
      title={title}
      trends={[trend]}
      days={days}
      select={select}
      control={
        kind === 'wait' && <Switcher label="Wait type" options={waits} value={wait} onChange={choose} fit />
      }
    />
  )
}

type Trend =
  | ReturnType<typeof usageTrends>[number]
  | ReturnType<typeof sessionTrend>
  | ReturnType<typeof modelUsage>
export function TrendCharts({
  trends,
  title,
  days,
  select,
  control,
}: Pick<Props, 'days' | 'select'> & {
  title: string
  trends: Trend[]
  control?: ReactNode
}) {
  const { cut, pick, hover, point } = useDateSelection(trends[0].current.dates[0])
  const { update } = useControlMotion()
  const [compare, toggle] = useState(false)
  const labels = trends[0].current.dates.map((d) => shortDate.format(parseDay(d)))
  const first = cut ? Math.min(...cut) : (hover ?? 0)
  const last = cut ? Math.max(...cut) : (hover ?? days - 1)
  const range = first === last ? labels[first] : labels[first] + ' – ' + labels[last]
  const hasPrior = trends.some(({ prior }) => prior.measured)
  return (
    <div className="fm-usage" role="group" aria-label={trends.length > 1 ? 'Factory activity' : title}>
      <SessionHeader
        heading={
          <motion.div className="line sf-wrap" {...update}>
            <h2>{title}</h2>
            {control}
            <div className="line sf-wrap">
              <small>{range}</small>
              {hasPrior && (
                <Button variant="quiet" aria-pressed={compare} onClick={() => toggle(!compare)}>
                  <i aria-hidden /> Prior {days} days
                </Button>
              )}
            </div>
          </motion.div>
        }
      >
        {trends.map(({ measure, current, prior }) => {
          const overall = current.range(0, days - 1)
          const inspected = !!cut || hover != null
          const summary = inspected ? current.range(first, last) : overall
          const previous = compare && prior.measured ? prior.range(first, last) : null
          const count = measure === 'Token consumption' || measure === 'Tokens' || measure === 'Calls'
          const percent = measure === 'First pass' || measure === 'Cached input'
          const format = (v: number | null) =>
            v == null ? '—' : count ? v.toLocaleString('en-US') : percent ? v + '%' : duration(v)
          const value = format(summary.value)
          const delta =
            !summary.partial && summary.value != null && previous?.value != null && !previous.partial
              ? percent
                ? summary.value - previous.value
                : previous.value
                  ? (summary.value / previous.value - 1) * 100
                  : null
              : null
          const before = compare && prior.measured ? prior.values : null
          const peak = Math.max(...[...current.values, ...(before ?? [])].map((n) => n ?? 0))
          const divisor = count || percent ? 1 : peak >= 60000 ? 60000 : 1000
          const suffix = count ? '' : percent ? '%' : divisor === 60000 ? 'm' : 's'
          const scale = (v: number | null) => (v == null ? null : v / divisor)
          const description =
            'detail' in summary && summary.value != null
              ? summary.detail + (summary.partial ? ' · partial' : '')
              : summary.partial
                ? 'Partial data'
                : summary.value == null && current.measured
                  ? empty[measure]
                  : captions[measure]
          return (
            <MetricPanel key={measure} className="fm-usage-row" aria-label={measure}>
              <div className="fm-usage-summary">
                <h3>{measure}</h3>
                <strong>
                  {count && overall.value != null ? tick.format(overall.value) : format(overall.value)}
                </strong>
                {overall.partial && inspected && <small>Partial period</small>}
                {inspected && <small>{value}</small>}
                <small>{description}</small>
                {delta != null && previous && (
                  <small>
                    <b>
                      {!percent && delta !== 0 && Math.abs(delta) < 0.1
                        ? delta > 0
                          ? 'Up <0.1'
                          : 'Down <0.1'
                        : (delta > 0 ? '+' : '') + Number(delta.toFixed(1))}
                      {percent ? ' pp' : '%'}
                    </b>{' '}
                    vs {format(previous.value)}
                  </small>
                )}
                {cut && sessionAction(select, measure + ' · ' + range, summary.sessions)}
              </div>
              {current.measured || before ? (
                <AreaChart
                  controlled
                  exactDays
                  values={current.values.map(scale)}
                  before={before?.map(scale)}
                  mark={(n) => tick.format(n) + suffix}
                  name={(i) => labels[i]}
                  cut={cut}
                  onCut={pick}
                  here={hover}
                  onHere={point}
                  pinDay
                  label={measure}
                  says={range + ' · ' + value + ' · ' + description}
                />
              ) : (
                <small className="fm-usage-empty">
                  {summary.partial && !('detail' in summary)
                    ? 'No dated measurements available'
                    : empty[measure]}
                </small>
              )}
            </MetricPanel>
          )
        })}
        <div className="line sf-wrap">
          <small>
            {trends.length === 1 && 'By session start. '}
            {cut
              ? trends.length === 1
                ? 'Showing selected dates.'
                : 'Showing the selected dates across all three metrics.'
              : 'Hover to compare days. Click a day or drag across dates to see sessions.'}
          </small>
          {cut && (
            <Button
              variant="quiet"
              onClick={() => {
                pick(null)
                point(null)
              }}
            >
              Clear range
            </Button>
          )}
        </div>
      </SessionHeader>
    </div>
  )
}
