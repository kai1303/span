import { MotionButton } from '../primitives'
import { motion, useReducedMotion } from 'motion/react'
import { useActiveTooltipLabel, useIsTooltipActive } from 'recharts'
import { color, number } from './chartTheme'
// Keep the path commands identical for collapsed, square and rounded bars
// so Motion can interpolate between stacks without separating their segments.
export function barPath(x: number, y: number, width: number, height: number, round: boolean) {
  const r = round ? Math.min(4, width / 2, Math.abs(height) / 2) : 0
  const right = x + width
  const bottom = y + height
  const top = y + Math.sign(height) * r
  return `M${x},${bottom} V${top} Q${x},${y} ${x + r},${y} H${right - r} Q${right},${y} ${right},${top} V${bottom} Z`
}

// Use the tooltip selection for every segment, including keyboard navigation.
export function AnimatedBar({
  label,
  index,
  fill,
  base,
  target,
  inView,
}: {
  label: string
  index: number
  fill: string
  base: string
  target: string
  inView: boolean
}) {
  const active = useActiveTooltipLabel()
  const selected = useIsTooltipActive() && active != null
  const reduced = useReducedMotion()
  return (
    <motion.path
      stroke="none"
      fill={fill}
      initial={reduced ? false : { d: base }}
      animate={{
        d: inView || reduced ? target : base,
        opacity: selected && active !== label ? 0.54 : 1,
        filter: selected && active === label ? 'brightness(1.12)' : 'brightness(1)',
      }}
      transition={{
        duration: reduced ? 0 : 0.13,
        d: {
          duration: reduced ? 0 : 0.42,
          delay: reduced ? 0 : Math.min(index, 10) * 0.018,
          ease: [0.22, 0.72, 0.22, 1],
        },
      }}
    />
  )
}

export type BarData = {
  summary?: { label: string; values: Record<string, number> }
  data: { label: string; values: Record<string, number> }[]
  series: { key: string; label: string; color?: string }[]
}

export function barTotal(values: Record<string, number>, series: BarData['series']) {
  return series.reduce((sum, s) => sum + (values[s.key] ?? 0), 0)
}

export function BarReadout({
  data,
  series,
  unit,
  hidden,
  toggle,
  summary,
  percent,
}: BarData & {
  percent?: boolean
  unit: string
  hidden: string[]
  toggle: (key: string) => void
}) {
  const reduced = useReducedMotion()
  const label = useActiveTooltipLabel()
  const active = useIsTooltipActive()
  const row = (active ? data.find((d) => d.label === label) : undefined) ?? summary
  const total = percent
    ? row
      ? barTotal(row.values, series)
      : data.reduce((sum, d) => sum + barTotal(d.values, series), 0)
    : 0
  function value(key: string) {
    const v = row ? (row.values[key] ?? 0) : data.reduce((sum, d) => sum + (d.values[key] ?? 0), 0)
    if (percent) return total ? number(Math.round((v * 1000) / total) / 10) + '%' : '—'
    return number(v) + unit
  }
  return (
    <div className="hm-legend" data-single={series.length === 1}>
      <small aria-live="polite">{row?.label ?? 'Total'}</small>
      {series.map((s, i) => {
        const enabled = !hidden.includes(s.key)
        const amount = (
          <motion.strong
            key={row?.label ?? 'total'}
            initial={reduced ? false : { opacity: 0.65 }}
            animate={{ opacity: 1 }}
            transition={{ duration: reduced ? 0 : 0.1 }}
          >
            {enabled ? value(s.key) : '—'}
          </motion.strong>
        )
        if (series.length === 1) return <span key={s.key}>{amount}</span>
        return (
          <MotionButton
            key={s.key}
            type="button"
            aria-pressed={enabled}
            aria-label={s.label}
            whileHover={{ backgroundColor: 'var(--subtle)' }}
            transition={{ duration: reduced ? 0 : 0.12 }}
            onClick={() => toggle(s.key)}
          >
            <span>
              <i style={{ background: s.color ?? color(i) }} />
              {s.label}
            </span>
            {amount}
          </MotionButton>
        )
      })}
    </div>
  )
}
