// Adapted from Illos Endpoint ranking (MIT, see Illos-LICENSE.txt).
import { useState } from 'react'
import { motion, useReducedMotion } from 'motion/react'
import { Button } from './primitives'
import { ChartReadout, useChartSweep, useChartEmphasis } from './ChartMotion'
import './operationalCharts.css'

type Item = { name: string; display: string; value: number | null; trend: (number | null)[] }
type Props = {
  describe?: (index: number, value: number | null) => string
  label: string
  items: Item[]
  selected?: string
  onSelect: (name: string) => void
}

const Target = motion.create(Button)
export function RankedTrends({ describe, label, items, selected, onSelect }: Props) {
  const [hover, point] = useState<{ name: string; index: number } | null>(null)
  const item = items.find((i) => i.name === hover?.name)
  const reduced = useReducedMotion()
  const sweep = useChartSweep()
  const emphasis = useChartEmphasis()
  const ordered = [...items].sort((a, b) => (b.value ?? -1) - (a.value ?? -1))
  const peak = Math.max(1, ...ordered.flatMap((item) => item.trend.map((v) => v ?? 0)))
  return (
    <div className="ds-ranked" role="group" aria-label={label}>
      {ordered.map(({ name, display, value, trend }, i) => (
        <motion.div
          key={name}
          layout={reduced ? false : 'position'}
          transition={{ duration: 0.28, ease: 'easeOut' }}
        >
          <Target
            {...emphasis}
            variant="quiet"
            disabled={value == null}
            aria-pressed={name === selected}
            aria-label={name + ', ' + display}
            onBlur={() => point(null)}
            onPointerLeave={() => point(null)}
            onFocus={(e) => {
              if (describe && e.currentTarget.matches(':focus-visible'))
                point({ name, index: trend.length - 1 })
            }}
            onKeyDown={(e) => {
              if (!describe) return
              if (e.key === 'Escape') point(null)
              if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
                e.preventDefault()
                point({
                  name,
                  index: Math.max(
                    0,
                    Math.min(
                      trend.length - 1,
                      (hover?.index ?? trend.length - 1) + (e.key === 'ArrowRight' ? 1 : -1),
                    ),
                  ),
                })
              }
            }}
            onClick={() => onSelect(name)}
          >
            <small>{value == null ? '—' : i + 1}</small>
            <span>{name}</span>
            <motion.span
              className="ds-ranked-trend"
              aria-hidden
              {...sweep(i)}
              onPointerMove={(e) => {
                if (!describe) return
                const rect = e.currentTarget.getBoundingClientRect()
                const index = Math.max(
                  0,
                  Math.min(
                    trend.length - 1,
                    Math.floor(((e.clientX - rect.left) * trend.length) / rect.width),
                  ),
                )
                if (name !== hover?.name || index !== hover?.index) point({ name, index })
              }}
            >
              {trend.map((n, index) => (
                <motion.i
                  initial={false}
                  animate={{
                    opacity: hover?.name === name && hover.index !== index ? 0.35 : n === 0 ? 0.3 : 1,
                  }}
                  transition={emphasis.transition}
                  key={index}
                  style={{
                    height: n == null ? 0 : n === 0 ? 1 : Math.max(1, Math.round((n / peak) * 8)) * 3,
                  }}
                />
              ))}
            </motion.span>
            <strong>{display}</strong>
          </Target>
        </motion.div>
      ))}
      {describe && (
        <ChartReadout active={!!item}>
          {item && hover && hover.index < item.trend.length
            ? item.name + ' · ' + describe(hover.index, item.trend[hover.index])
            : 'Hover over a trend or use the arrow keys to compare periods.'}
        </ChartReadout>
      )}
    </div>
  )
}
