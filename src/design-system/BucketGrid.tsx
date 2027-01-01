import { useState } from 'react'
import { motion, useReducedMotion } from 'motion/react'
import { ChartReadout, useChartEmphasis } from './ChartMotion'
import { Button } from './primitives'
import './operationalCharts.css'

type Props = {
  label: string
  bands: string[]
  columns: { label: string; counts: number[] }[]
  selected: number | null
  onSelect: (index: number | null) => void
  onInspect?: (index: number | null) => void
}

const Target = motion.create(Button)
export function BucketGrid({ label, bands, columns, selected, onSelect, onInspect }: Props) {
  const reduced = useReducedMotion()
  const emphasis = useChartEmphasis()
  const [hover, point] = useState<number | null>(null)
  const [band, focusBand] = useState<number | null>(null)
  const active = hover ?? selected
  const max = Math.max(1, ...columns.flatMap((c) => c.counts))
  const describe = (i: number) =>
    columns[i].label + ' · ' + bands.map((b, j) => b + ' ' + columns[i].counts[j]).join(', ')
  function inspect(i: number | null) {
    point(i)
    onInspect?.(i)
    if (i === null) focusBand(null)
  }
  function detail(i: number) {
    const { counts, label } = columns[i]
    const total = counts.reduce((a, b) => a + b, 0)
    if (!total) return label + ' · No observations'
    const j = band ?? counts.indexOf(Math.max(...counts))
    return (
      label +
      ' · ' +
      (band == null ? 'Most common range · ' : '') +
      bands[j] +
      ' · ' +
      counts[j] +
      ' of ' +
      total +
      ' (' +
      Math.round((1000 * counts[j]) / total) / 10 +
      '%)'
    )
  }
  return (
    <div
      className="ds-buckets"
      role="group"
      aria-label={label}
      onPointerLeave={() => inspect(null)}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          inspect(null)
          onSelect(null)
        }
      }}
    >
      <div>
        {bands.map((b) => (
          <small key={b}>{b}</small>
        ))}
        <small />
      </div>
      {columns.map(({ label, counts }, i) => (
        <Target
          {...emphasis}
          initial={reduced ? false : { opacity: 0.3, y: 5 }}
          whileInView={{
            opacity: 1,
            y: 0,
            transition: { duration: reduced ? 0 : 0.3, delay: reduced ? 0 : (0.2 * i) / columns.length },
          }}
          viewport={{ once: true }}
          key={label}
          variant="quiet"
          aria-label={describe(i)}
          aria-pressed={i === selected}
          onPointerEnter={() => inspect(i)}
          onFocus={(e) => {
            if (e.currentTarget.matches(':focus-visible')) inspect(i)
          }}
          onBlur={() => inspect(null)}
          onClick={() => {
            inspect(null)
            onSelect(selected === i ? null : i)
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
              e.preventDefault()
              inspect(i)
              const step = e.key === 'ArrowUp' ? -1 : 1
              focusBand(
                band == null
                  ? step > 0
                    ? 0
                    : bands.length - 1
                  : Math.max(0, Math.min(bands.length - 1, band + step)),
              )
            }
            const next = { ArrowLeft: i - 1, ArrowRight: i + 1, Home: 0, End: columns.length - 1 }
            if (Object.hasOwn(next, e.key)) {
              e.preventDefault()
              const target =
                e.currentTarget.parentElement?.querySelectorAll('button')[next[e.key as keyof typeof next]]
              if (target) {
                target.focus()
                focusBand(band)
              }
            }
          }}
        >
          {counts.map((n, j) => (
            <motion.span
              key={j}
              data-hot={!!n}
              data-active={active === i}
              onPointerMove={() => {
                if (hover !== i) inspect(i)
                focusBand(j)
              }}
              initial={false}
              animate={{ opacity: active == null || active === i ? 1 : 0.64 }}
              transition={emphasis.transition}
              data-inspect={i === active && band === j}
              style={{ '--density': 12 + Math.pow(n / max, 0.75) * 88 + '%' } as React.CSSProperties}
            >
              {active === i ? n : ''}
            </motion.span>
          ))}
          <small>{label}</small>
        </Target>
      ))}
      <ChartReadout active={active != null}>
        {active == null ? 'Brighter dots mean more attempts. Select a column to pin it.' : detail(active)}
      </ChartReadout>
    </div>
  )
}
