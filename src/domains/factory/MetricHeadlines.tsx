import { useState, useEffect } from 'react'
import { sessionAction } from './SessionAction'
import { motion } from 'motion/react'
import { TrendingUp, TrendingDown, Minus } from 'lucide-react'
import { Button, ShaderDonut, ShaderSparkline, useControlMotion } from '../../design-system'
import { cycle, firstPass, metricLabel, mode, usage, waiting, type SessionMetric } from './metrics'
import { lead } from './metricAnalysis'
import { headlineValues, headlineTrends, type Section } from './headlineTrends'

const Card = motion.create(Button)
const entrance = {
  start: { opacity: 0.4, y: 9 },
  ready: { opacity: 1, y: 0, transition: { duration: 0.36, ease: 'easeOut' as const } },
}
type SelectRows = (label: string, rows: SessionMetric[]) => void

export function Headlines({
  repo,
  profile,
  now,
  days,
  section,
  rows,
  prior,
  select,
}: {
  repo: string
  profile: string
  now: number
  days: number
  section: Section
  rows: SessionMetric[]
  prior: SessionMetric[]
  select: SelectRows
}) {
  const cur = headlineValues(rows, now, section)
  const prev = headlineValues(prior, now, section)
  const { update, transition, reduced } = useControlMotion()
  const scope = JSON.stringify([days, repo, profile])
  const [pinned, pin] = useState('')
  useEffect(() => pin(''), [scope])
  const [cursor, move] = useState<{ scope: string; index: number } | null>(null)
  const series = headlineTrends(rows, now, days, section)
  const point = cursor?.scope === scope ? cursor.index : null
  function inspect(index: number | null) {
    move(index == null ? null : { scope, index })
  }
  const last = series.length - 1
  const selected = point == null ? null : series[point]
  function card(
    label: string,
    metric: keyof typeof cur,
    filter: (r: SessionMetric) => boolean,
    kind: 'count' | 'duration' | 'percent' | 'tokens' = 'count',
    lower = false,
    toneColor: 'mint' | 'violet' | 'blue' = 'mint',
  ) {
    const value = cur[metric]
    const before = metric === 'tokens' && (cur.missing || prev.missing) ? null : prev[metric]
    const matches = rows.filter(filter)
    const previous = prior.length ? before : null
    const direction = value == null || previous == null ? null : Math.sign(value - previous)
    const delta =
      value == null || previous == null
        ? null
        : kind === 'percent'
          ? Number((value - previous).toFixed(1))
          : value === previous
            ? 0
            : previous
              ? (100 * (value - previous)) / previous
              : null
    const trend =
      delta == null
        ? previous === 0
          ? 'Previously 0'
          : 'No baseline'
        : delta === 0
          ? 'Unchanged'
          : (Math.abs(delta) < 0.1
              ? delta > 0
                ? 'Up <0.1'
                : 'Down <0.1'
              : (delta > 0 ? '+' : '−') + Number(Math.abs(delta).toFixed(1))) +
            (kind === 'percent' ? ' pp' : '%')
    const Icon = direction === 1 ? TrendingUp : direction === -1 ? TrendingDown : Minus

    const tone = direction ? ((lower ? direction < 0 : direction > 0) ? 'up' : 'down') : undefined
    const current = metricLabel(value, kind)
    const comparison = value == null ? 'Awaiting data' : delta ? trend + ' vs prior' : trend
    const baseline = previous == null ? '' : ', previous period ' + metricLabel(previous, kind)

    const samples = series.map((s) => s[metric])
    const snapshot = selected ?? cur
    const parts =
      metric === 'first'
        ? [
            { key: 'clean', label: 'First pass', value: snapshot.passed, color: '#72c4fb' },
            {
              key: 'later',
              label: 'After retry',
              value: snapshot.reviewed - snapshot.passed,
              color: '#78749e',
            },
          ]
        : metric === 'cached'
          ? [
              { key: 'cached', label: 'Cached', value: snapshot.input, color: '#42d8c4' },
              { key: 'fresh', label: 'Uncached', value: snapshot.uncached, color: '#78749e' },
            ]
          : null
    const detail = selected
      ? selected.label +
        ' · ' +
        (selected[metric] == null
          ? 'No data'
          : metricLabel(selected[metric], kind) +
            (metric === 'tokens' && selected.missing ? ' · partial' : ''))
      : null
    const breakdown = parts?.map((p) => p.label + ' ' + p.value.toLocaleString('en-US')).join(', ')
    const active = pinned === label && matches.length > 0
    const button = (
      <Card
        variants={reduced ? undefined : entrance}
        whileHover={reduced ? undefined : { y: -1 }}
        whileFocus={reduced ? undefined : { y: -1 }}
        transition={transition}
        key={label}
        variant="quiet"
        className="ws-metric fm-kpi"
        aria-label={
          `${label} ${current}${baseline}, ${comparison}` +
          (detail ? ', ' + detail : '') +
          (breakdown ? ', ' + breakdown : '')
        }
        aria-keyshortcuts={'ArrowLeft ArrowRight Home End Escape'}
        onFocus={(e) => {
          if (!parts && e.currentTarget.matches(':focus-visible')) inspect(last)
        }}
        onBlur={() => inspect(null)}
        onKeyDown={(e) => {
          const index = point ?? last
          switch (e.key) {
            case 'ArrowLeft':
              inspect(Math.max(0, index - 1))
              break
            case 'ArrowRight':
              inspect(Math.min(last, index + 1))
              break
            case 'Home':
              inspect(0)
              break
            case 'End':
              inspect(last)
              break
            case 'Escape':
              inspect(null)
              break
            default:
              return
          }
          e.preventDefault()
        }}
        disabled={!matches.length}
        aria-pressed={active}
        onClick={() => pin(active ? '' : label)}
      >
        <span className="metric-label">{label}</span>
        <motion.strong key={scope} {...update} className="fm-current">
          {current}
        </motion.strong>
        {snapshot[metric] == null && (parts || value == null) ? (
          <span className="fm-mini-empty">No measurements</span>
        ) : parts ? (
          <ShaderDonut compact data={parts} label={label} />
        ) : (
          <ShaderSparkline
            values={samples}
            active={point}
            onInspect={inspect}
            variant={kind === 'duration' || metric === 'perFeature' ? 'smooth' : 'bars'}
            tone={toneColor}
          />
        )}
        {detail ? (
          <small className="fm-sample">{detail}</small>
        ) : (
          <small data-trend={tone}>
            <Icon size={14} />
            {previous != null && delta ? trend + ' vs ' + metricLabel(previous, kind) : comparison}
          </small>
        )}
      </Card>
    )
    return (
      <div className="fm-card" key={label}>
        {button}
        {active && sessionAction(select, label, matches)}
      </div>
    )
  }

  const first = card('First-pass success', 'first', (r) => firstPass(r) != null, 'percent')
  const cards =
    section === 'Overview'
      ? [
          card('PRs created', 'prs', (r) => r.stage === 'approved' && !!r.pr),
          card(
            'Avg. time to PR',
            'cycle',
            (r) => r.stage === 'approved' && cycle(r) != null,
            'duration',
            true,
            'violet',
          ),
          first,
        ]
      : section === 'Bottlenecks'
        ? [
            card('Avg. time to delivery', 'lead', (r) => lead(r) != null, 'duration', true),
            card('Avg. queue wait', 'queue', (r) => r.timing?.queueMs != null, 'duration', true, 'violet'),
            card('Avg. decision wait', 'wait', (r) => waiting(r, now) != null, 'duration', true, 'blue'),
          ]
        : section === 'Quality'
          ? [
              first,
              card('Automatic repairs', 'repairs', (r) => !!r.repairs.length, 'count', true, 'violet'),
              card('Failed sessions', 'failed', (r) => r.stage === 'failed', 'count', true, 'blue'),
            ]
          : section === 'Models'
            ? [
                card('Auto sessions', 'auto', (r) => mode(r) === 'Auto'),
                card(
                  'Always High sessions',
                  'high',
                  (r) => mode(r) === 'Always High',
                  'count',
                  false,
                  'violet',
                ),
                card('Unknown policy', 'unknown', (r) => mode(r) === 'Unknown', 'count', true, 'blue'),
              ]
            : [
                card(
                  cur.missing && cur.tokens != null ? 'Tokens · partial' : 'Total tokens',
                  'tokens',
                  (r) => usage([r]).value != null,
                  'tokens',
                  true,
                ),
                card(
                  'Tokens per delivery',
                  'perFeature',
                  (r) => r.stage === 'approved' && usage([r]).complete != null,
                  'tokens',
                  true,
                  'violet',
                ),
                card('Cached input share', 'cached', (r) => usage([r]).mix.measured > 0, 'percent'),
              ]
  return (
    <div
      className="fm-summary"
      onKeyDown={(e) => {
        if (e.key === 'Escape') pin('')
      }}
    >
      <motion.div
        className="ws-metrics fm-kpis"
        initial={reduced ? false : 'start'}
        animate="ready"
        variants={{ ready: { transition: { staggerChildren: reduced ? 0 : 0.055 } } }}
      >
        {cards}
      </motion.div>

      <small className="fm-kpi-note">
        {rows.length} {rows.length === 1 ? 'session' : 'sessions'} ·{' '}
        {days === 90 ? 'Weekly' : days === 30 ? 'Every 3 days' : 'Daily'} by session start
        <span>vs prior {days} days</span>
      </small>
    </div>
  )
}
