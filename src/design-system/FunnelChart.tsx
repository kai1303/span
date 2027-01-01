// Adapted from Illos free Area chart and Funnel chart. See Illos-LICENSE.txt.
import { useState } from 'react'
import { motion } from 'motion/react'
import { ChartReadout, useChartReveal, useChartEmphasis } from './ChartMotion'
import { Button } from './primitives'
import { ShaderField } from './IllosField'
import { cutFunnel, funnel } from './illosShape'
import { blank, number } from './home/chartTheme'
import './illos-charts.css'

export type FunnelStep = { name: string; count: number }
type Props = {
  continuous?: boolean
  renderSelection?: (step: FunnelStep) => React.ReactNode
  label: string
  steps: FunnelStep[]
  onSelect?: (step: FunnelStep | null) => void
}
const pct = (value: number, base: number) => (base ? Math.round((value / base) * 1000) / 10 + '%' : '—')
const Target = motion.create(Button)
export function FunnelChart({ label, steps: list, onSelect, renderSelection, continuous }: Props) {
  const reveal = useChartReveal()
  const emphasis = useChartEmphasis()
  const [picked, setPicked] = useState<number | null>(null)
  const [over, setOver] = useState<number | null>(null)
  const n = list.length
  const first = list[0]?.count ?? 0
  const lost = list.slice(1).map((s, i) => Math.max(0, list[i]!.count - s.count))
  // Where the largest share of those still there leaves, not the most people: that is the step to fix.
  const leak = lost.map((l, i) => (list[i]!.count ? l / list[i]!.count : 0))
  const worst = Math.max(0, ...leak) > 0 ? leak.indexOf(Math.max(...leak)) : -1
  const at = over ?? picked
  const step = at === null ? undefined : list[at]

  if (
    !first ||
    n < 2 ||
    n > 5 ||
    list.some(
      (s, i) => !Number.isSafeInteger(s.count) || s.count < 0 || (i > 0 && s.count > list[i - 1].count),
    )
  )
    return blank
  const last = list[n - 1]
  const change =
    step && at != null
      ? [
          at > 0 && list[at - 1].count > 0
            ? pct(lost[at - 1], list[at - 1].count) + ' drop from ' + list[at - 1].name
            : '',
          at < n - 1 && step.count > 0
            ? pct(lost[at], step.count) + ' yet to reach ' + list[at + 1].name
            : '',
        ]
          .filter(Boolean)
          .join(' · ')
      : ''
  function choose(i: number | null) {
    setOver(null)
    setPicked(i)
    onSelect?.(i === null ? null : list[i])
  }
  return (
    <motion.div
      {...reveal}
      className="ds-illos"
      role="group"
      aria-label={label}
      onKeyDown={(e) => {
        if (e.key === 'Escape') choose(null)
      }}
    >
      <div className="ds-illos-readout" role="status">
        <div>
          <strong>{step ? number(step.count) : pct(last.count, first)}</strong>{' '}
          {step ? step.name : 'reached ' + last.name}
        </div>
        <ChartReadout active={!!step}>
          {step
            ? number(step.count) +
              ' of ' +
              number(first) +
              ' sessions · ' +
              pct(step.count, first) +
              (change ? ' · ' + change : '')
            : worst >= 0
              ? 'Largest drop after ' + list[worst].name + ' · ' + pct(lost[worst], list[worst].count)
              : 'All sessions reached the last stage'}
        </ChartReadout>
      </div>
      <div className="ds-illos-stream">
        <ShaderField
          continuous={continuous}
          field={(s) => {
            const value = funnel(
              s,
              (i) => s.v[i]!,
              n,
              (i) => (i === worst ? 1 : 0),
            )
            const segment = Math.min(n - 1, Math.floor((s.x / s.w) * n))
            return renderSelection && value > 0 ? value * (0.38 + 0.62 * s.v[n + segment]!) : value
          }}
          over={(pen) =>
            first &&
            cutFunnel(
              pen,
              (i) => pen.v[i]!,
              n,
              (i) => pen.v[n + i]!,
            )
          }
          to={[
            ...list.map((s) => (first ? Math.min(1, s.count / first) : 0)),
            ...list.map((_, i) => (at === null || at === i ? 1 : renderSelection && picked === i ? 0.6 : 0)),
          ]}
          className="ds-illos-funnel-field"
        />
        {/* How many leave, over where they do. */}
        {first > 0 &&
          lost.map(
            (l, i) =>
              l > 0 && (
                <span
                  key={i}
                  aria-hidden="true"
                  className="ds-illos-loss"
                  data-largest={i === worst}
                  style={{ left: `${((i + 1.02) / n) * 100}%` }}
                >
                  −{pct(l, list[i]!.count)}
                </span>
              ),
          )}
      </div>

      <div className="ds-illos-steps" data-pin={!!renderSelection}>
        {list.map((s, i) => (
          <Target
            {...emphasis}
            variant="quiet"
            key={s.name}
            aria-pressed={picked === i}
            aria-label={s.name + ', ' + number(s.count) + ', ' + pct(s.count, first)}
            onClick={() => choose(picked === i ? null : i)}
            onMouseEnter={() => setOver(i)}
            onMouseLeave={() => setOver(null)}
            onFocus={(e) => {
              if (e.currentTarget.matches(':focus-visible')) setOver(i)
            }}
            onBlur={() => setOver(null)}
          >
            <span>{s.name}</span>
            <b>{number(s.count)}</b>
            <span>{pct(s.count, first)}</span>
            {renderSelection && (
              <motion.i
                aria-hidden
                initial={false}
                animate={{ opacity: picked === i ? 1 : 0, scaleX: picked === i ? 1 : 0 }}
                transition={emphasis.transition}
              />
            )}
          </Target>
        ))}
      </div>
      {picked != null && list[picked] && renderSelection?.(list[picked])}
    </motion.div>
  )
}
