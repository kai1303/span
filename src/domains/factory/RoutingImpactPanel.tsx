import { useMemo, useState } from 'react'
import { motion } from 'motion/react'
import { ChevronRight } from 'lucide-react'
import { Button, Collapse, MotionButton, Switcher, useControlMotion } from '../../design-system'
import { example } from '../workspace/repository'
import { MetricPanel } from './MetricPanel'
import { metricBar } from './MetricCharts'
import { sessionAction } from './SessionAction'
import { compact, duration, ratio } from './metrics'
import { labels } from './factoryProfiles'
import { checks, type AgentRole } from './model'
import { routeText, type RoutingProps } from './RoutingApprovalPanel'
import { routingImpact } from './routingImpact'
import { matchesSettings, type RoutingRule } from './routingApproval'
import type { ChartProps } from './FactoryOperations'

const measures = ['Tokens', 'Time', 'First pass', 'Fallbacks'] as const
type Measure = (typeof measures)[number]
type Comparison = ReturnType<typeof routingImpact>['results'][number]
const format = (value: number | null, measure: Measure) =>
  value == null
    ? '—'
    : measure === 'Time'
      ? duration(value)
      : measure === 'Tokens'
        ? compact(value)
        : value + '%'
const value = (m: Measure, g: Comparison['a']) =>
  m === 'Tokens' ? g.tokens : m === 'Time' ? g.ms : m === 'First pass' ? g.first : g.fallback
const change = (delta: number | null) =>
  delta == null ? '—' : (delta > 0 ? '+' : '') + Number(delta.toFixed(1)) + ' pp'

function details(group: Comparison, measure: Measure) {
  const { a, b } = group
  if (measure === 'Fallbacks') return b.fallbackRows.length + ' of ' + b.n + ' switched runs used fallback'
  const delta = measure === 'Tokens' ? group.savedTokens : measure === 'Time' ? group.savedMs : null
  const impact =
    measure === 'First pass'
      ? change(group.firstDelta)
      : delta == null
        ? ''
        : format(Math.abs(delta), measure) + (delta < 0 ? ' more' : ' saved')
  return [
    'Original ' + format(value(measure, a), measure) + ' → Rollout ' + format(value(measure, b), measure),
    impact,
    group.note,
  ]
    .filter(Boolean)
    .join(' · ')
}

function breakdown(g: Comparison) {
  const { a, b } = g
  return (
    <div className="fm-route-measures">
      {(
        [
          ['Tokens', 'Tokens per run'],
          ['Time', 'Time per run'],
          ['First pass', 'First pass'],
        ] as const
      ).map(([m, label]) => (
        <div key={m}>
          <small>{label}</small>
          {format(value(m, a), m)} → {format(value(m, b), m)}
        </div>
      ))}
      {g.rule.role !== 'review' && (
        <div>
          <small>First test pass</small>
          {format(a.tests, 'First pass')} → {format(b.tests, 'First pass')}
        </div>
      )}
      <div>
        <small>Fallbacks</small>
        {b.fallbackRows.length} of {b.n}
      </div>
    </div>
  )
}

export function RoutingImpactPanel({
  rows,
  select,
  role,
  routing,
  onRollback,
}: ChartProps & { role?: AgentRole; routing: RoutingProps; onRollback: (rule: RoutingRule) => void }) {
  const { transition, update } = useControlMotion()
  const [measure, choose] = useState<Measure>('Tokens')
  const [pin, setPin] = useState<string>()
  const [hover, preview] = useState<string>()
  const [focus, point] = useState<string>()
  const active = example ? routing.demo : (routing.board.factoryProfiles?.routing ?? [])
  const { results, tokens, ms, switched, compared, fallback } = useMemo(
    () => routingImpact(rows, active, role),
    [rows, active, role],
  )
  const selected = results.find((g) => g.key === pin)
  const current = results.find((g) => g.key === (hover ?? focus ?? pin))
  const max =
    measure === 'Tokens' || measure === 'Time'
      ? Math.max(1, ...results.flatMap((g) => [value(measure, g.a) ?? 0, value(measure, g.b) ?? 0]))
      : 100
  const rate = ratio(fallback, switched)
  const countText = compared + ' of ' + switched + ' switched stage runs compared'
  const filtered = measure === 'Fallbacks'
  if (!results.length)
    return (
      <MetricPanel heading="Routing impact">
        <small>
          No completed stage runs with rollout data in this period. Tracking starts with newly submitted
          tasks.
        </small>
      </MetricPanel>
    )
  return (
    <MetricPanel
      heading={
        <>
          <h2>Routing impact</h2>
          <Switcher fit label="Routing impact measure" options={measures} value={measure} onChange={choose} />
        </>
      }
      className="fm-impact"
      onKeyDown={(e) => {
        if (e.key === 'Escape') setPin(undefined)
      }}
    >
      {selected &&
        sessionAction(
          select,
          selected.stage + ' · ' + selected.label + (filtered ? ' · Fallbacks' : ' · Routing impact'),
          filtered ? selected.b.fallbackRows : [...selected.a.rows, ...selected.b.rows],
          { role: selected.rule.role },
        )}
      <div className="fm-impact-totals">
        <div>
          <small>{tokens != null && tokens < 0 ? 'Extra tokens' : 'Tokens saved'}</small>
          <strong>{tokens == null ? '—' : compact(Math.abs(tokens))}</strong>
        </div>
        <div>
          <small>{ms != null && ms < 0 ? 'Extra work time' : 'Work time saved'}</small>
          <strong>{ms == null ? '—' : duration(Math.abs(ms))}</strong>
        </div>
        <div>
          <small>Fallback rate</small>
          <strong>{rate == null ? '—' : rate + '%'}</strong>
        </div>
      </div>
      <div className="line sf-wrap fm-impact-key">
        <small>
          {filtered
            ? fallback + ' fallbacks in ' + switched + ' switched stage runs'
            : 'Estimated · ' + countText}
        </small>
        {!filtered && (
          <small>
            <i />
            Original <i />
            Rollout {measure === 'First pass' ? '' : '· avg. per run'}
          </small>
        )}
      </div>
      <div>
        {results.map((g) => {
          const id = g.key,
            open = pin === id
          const { a, b } = g
          const name = g.stage + ' · ' + labels[g.rule.profile] + ' · ' + g.label
          const live = g.approved && matchesSettings(g.approved, routing.board)
          const action = g.approved && !live ? 'Inactive' : g.action
          return (
            <div key={id}>
              <MotionButton
                variant="quiet"
                className="fm-impact-row"
                aria-label={name + ', ' + details(g, measure)}
                aria-expanded={open}
                onClick={() => setPin(open ? undefined : id)}
                onHoverStart={() => preview(id)}
                onHoverEnd={() => preview(undefined)}
                onFocus={() => point(id)}
                onBlur={() => point(undefined)}
                initial={false}
                animate={{ backgroundColor: open ? 'var(--subtle)' : 'transparent' }}
                whileHover={{ backgroundColor: 'var(--subtle)' }}
                whileFocus={{ backgroundColor: 'var(--subtle)' }}
                transition={transition}
              >
                <span>
                  <strong>{g.stage}</strong>
                  <small>
                    {labels[g.rule.profile]} · {g.label}
                  </small>
                </span>
                <motion.span className="fm-impact-bars" key={measure} {...update}>
                  {(filtered ? [b] : [a, b]).map((s) => (
                    <span key={s === a ? 'original' : 'rollout'}>
                      {metricBar(
                        measure,
                        value(measure, s),
                        max,
                        filtered ? '#e9ae60' : s === a ? '#9e9cf9' : '#4ad6c3',
                        false,
                        null,
                      )}
                      <span>{format(value(measure, s), measure)}</span>
                    </span>
                  ))}
                </motion.span>
                <small className={action === 'Consider rollback' ? 'fm-impact-warning' : ''}>{action}</small>
                <motion.span animate={{ rotate: open ? 90 : 0 }} transition={transition}>
                  <ChevronRight size={14} />
                </motion.span>
              </MotionButton>
              <Collapse open={open}>
                <div className="fm-route-details fm-impact-details">
                  <div>
                    <strong>{routeText(g.rule)}</strong>
                    <small>
                      {name} · {g.rule.share}% rollout · {checks[g.rule.check]} ·{' '}
                      {g.rule.specKit ? 'Spec Kit' : 'Direct task'}
                    </small>
                    <small>
                      {a.n} original · {b.n} rollout · {a.measured + b.measured} with complete usage and time
                    </small>
                  </div>
                  {breakdown(g)}
                  <div>
                    {b.reasons.length
                      ? b.reasons.map((reason) => reason.name + ' · ' + reason.rows.length).join('    /    ')
                      : 'No fallback recorded'}
                  </div>
                  <div className="line sf-wrap">
                    <strong>{g.note}</strong>
                    {g.approved && (
                      <Button variant="pill" onClick={() => onRollback(g.approved!)}>
                        Roll back
                      </Button>
                    )}
                  </div>
                </div>
              </Collapse>
            </div>
          )
        })}
      </div>
      <small className="fm-impact-caption">
        {current
          ? details(current, measure)
          : filtered
            ? 'Select a stage to inspect its first fallback reason and affected sessions.'
            : 'Select a stage to inspect the comparison and fallback reasons.'}
      </small>
      <small>
        Savings compare matching tasks from the same rollout, including retries. Estimates require 10 runs per
        group with complete usage and time. First pass measures sessions without repairs.
      </small>
    </MetricPanel>
  )
}
