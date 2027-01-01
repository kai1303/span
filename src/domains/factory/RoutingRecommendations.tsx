import { useState, useMemo } from 'react'
import { motion } from 'motion/react'
import { ArrowRight, ChevronRight } from 'lucide-react'
import { Button, Collapse, MotionButton, Switcher, useControlMotion } from '../../design-system'
import type { ChartProps } from './FactoryOperations'
import { MetricPanel } from './MetricPanel'
import { metricBar } from './MetricCharts'
import { sessionAction } from './SessionAction'
import {
  modelRecommendations,
  routingPreview,
  minimumSamples,
  type Recommendation,
} from './modelRecommendations'
import { duration, compact, ratio } from './metrics'
import type { AgentRole } from './model'
import { RoutingApprovalPanel, type RoutingProps } from './RoutingApprovalPanel'
import { RoutingImpactPanel } from './RoutingImpactPanel'
import type { RoutingRule } from './routingApproval'

const shares = [25, 50, 100] as const
function Evidence({ item }: { item: Recommendation }) {
  const { match, role, reason } = item
  if (!match) return null
  const { n, peerCount, observed, projected } = match
  const measures = [
    ['Tokens', compact(observed.tokens / n), compact(projected.tokens / n)],
    ['Work time', duration(observed.ms / n), duration(projected.ms / n)],
    ...(role === 'delivery'
      ? [['Delivered', ratio(observed.delivery, n) + '%', ratio(projected.delivery, n) + '%']]
      : [
          ...(role === 'review'
            ? []
            : [['First test pass', ratio(observed.tests, n) + '%', ratio(projected.tests, n) + '%']]),
          ['No repairs', ratio(observed.first, n) + '%', ratio(projected.first, n) + '%'],
          ['Passed review', ratio(observed.passed, n) + '%', ratio(projected.passed, n) + '%'],
        ]),
  ]
  return (
    <div className="fm-route-details">
      <div className="line sf-wrap fm-route-pair">
        <strong>
          {match.from} ({n})
        </strong>
        <ArrowRight size={14} />
        <strong>
          {match.to} ({peerCount})
        </strong>
        <small>{match.confidence}</small>
      </div>
      <div className="fm-route-measures">
        {measures.map(([label, from, to]) => (
          <div key={label}>
            <small>{label}</small>
            <div>
              {from} → {to}
            </div>
          </div>
        ))}
      </div>
      <small>
        {reason
          ? 'Excluded from the preview. ' + reason + '.'
          : role === 'delivery'
            ? 'Delivery is automated. This comparison is for historical sessions only.'
            : 'Fallback on retry · ' + match.from + '.'}{' '}
        Estimates use recorded retries and the original mix of sessions.
      </small>
    </div>
  )
}

export function ModelRecommendations({
  rows,
  select,
  role,
  routing,
}: ChartProps & { role?: AgentRole; routing: RoutingProps }) {
  const items = useMemo(() => modelRecommendations(rows, role), [rows, role])
  const [rollback, confirm] = useState<{ rule: RoutingRule; version: number }>()
  const [stage, inspect] = useState<AgentRole>()
  const [open, toggle] = useState(false)
  const [share, setShare] = useState<(typeof shares)[number]>(100)
  const { transition, update } = useControlMotion()
  const active = items.find((i) => i.role === stage)
  const percent = open ? share : 100
  const { starts, observed, projected } = routingPreview(items, percent)
  const eligible = items.filter((i) => !i.reason)
  return (
    <>
      <MetricPanel
        heading="Model recommendations"
        className="fm-recommend"
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            if (stage) inspect(undefined)
            else toggle(false)
          }
        }}
      >
        {active?.match &&
          sessionAction(
            select,
            active.stage + ' · ' + active.match.from + ' vs ' + active.match.to,
            active.match.rows,
            { role: active.role },
          )}
        {starts > 0 ? (
          <div className="line sf-wrap fm-route-summary">
            <motion.div key={percent} role="status" {...update}>
              <strong>{compact(observed.tokens - projected.tokens)}</strong> fewer tokens
              <span> · </span>
              <strong>{duration(Math.max(0, observed.ms - projected.ms))}</strong> saved
              <small>
                Estimated for {percent}% of {starts} matched stage runs · {eligible.length}{' '}
                {eligible.length === 1 ? 'suggestion' : 'suggestions'}
              </small>
            </motion.div>
            <Button variant="pill" aria-expanded={open} onClick={() => toggle(!open)}>
              {open ? 'Close preview' : 'Preview savings'}
            </Button>
          </div>
        ) : (
          <small>No switch meets the evidence and quality requirements in this period.</small>
        )}
        <Collapse open={open && starts > 0}>
          <div className="fm-route-preview">
            <div className="line sf-wrap">
              <strong>Share of eligible runs to switch</strong>
              <Switcher
                fit
                label="Simulated routing share"
                options={shares}
                optionLabel={(p) => p + '%'}
                value={share}
                onChange={setShare}
              />
            </div>
            {(['tokens', 'ms'] as const).map((k) => {
              const label = k === 'tokens' ? 'Tokens' : 'Work time'
              const show = k === 'tokens' ? compact : duration
              return (
                <div className="fm-route-estimate" key={k}>
                  <span>{label}</span>
                  <span>{show(observed[k])}</span>
                  {metricBar(label + ' after switch', projected[k], observed[k], '#51ceb7', false, null)}
                  <strong>{show(projected[k])}</strong>
                </div>
              )
            })}
            <small>
              Observed → estimated totals. Work time includes parallel runs. Live routing stays unchanged.
            </small>
          </div>
        </Collapse>
        <div>
          <div className="fm-route-line fm-route-head" aria-hidden>
            <span>Stage</span>
            <span>Observed</span>
            <span>Recommendation</span>
            <span>Tokens</span>
          </div>
          {items.map((item) => {
            const { match, reason, stage: name, role: key } = item
            const selected = stage === key
            return (
              <div key={key}>
                <MotionButton
                  className="fm-route-line"
                  variant="quiet"
                  disabled={!match}
                  aria-expanded={match ? selected : undefined}
                  onClick={() => inspect(selected ? undefined : key)}
                  initial={false}
                  animate={{ opacity: 1 }}
                  transition={transition}
                  whileHover={{ backgroundColor: 'var(--subtle)' }}
                  whileFocus={{ backgroundColor: 'var(--subtle)' }}
                >
                  <strong>{name}</strong>
                  <span>{item.baseline ?? '—'}</span>
                  <span className={reason ? '' : 'fm-route-improvement'}>
                    {reason && match ? 'Keep · ' + reason.toLowerCase() : (reason ?? match?.to)}
                  </span>
                  <span className={reason ? '' : 'fm-route-improvement'}>
                    {!reason && match
                      ? '−' + ratio((match.saved * percent) / 100, match.observed.tokens) + '%'
                      : '—'}
                  </span>
                  {match && (
                    <motion.span animate={{ rotate: selected ? 90 : 0 }} transition={transition}>
                      <ChevronRight size={14} />
                    </motion.span>
                  )}
                </MotionButton>
                <Collapse open={selected}>
                  <Evidence item={item} />
                </Collapse>
              </div>
            )
          })}
        </div>
        <small>
          Matched by repository, profile and checks. Suggestions require {minimumSamples}+ sessions per route,
          at least 5% fewer tokens per switch, no extra work time and no drop in pass rates.
        </small>
        <RoutingApprovalPanel
          {...routing}
          items={items}
          share={open ? share : 25}
          rollback={rollback && { ...rollback, close: () => confirm(undefined) }}
        />
      </MetricPanel>
      <RoutingImpactPanel
        {...{ rows, select, role, routing }}
        onRollback={(rule) => confirm({ rule, version: routing.board.version })}
      />
    </>
  )
}
