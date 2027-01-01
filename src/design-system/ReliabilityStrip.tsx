// Adapted from Illos Uptime card (MIT, see Illos-LICENSE.txt).
import { useState, type ReactNode } from 'react'
import { motion } from 'motion/react'
import { useChartReveal, useChartEmphasis, useChartCursor } from './ChartMotion'
import { useControlMotion } from './motion'
import { glow, ShaderField, soft } from './IllosField'
import './illos-charts.css'
import './operationalCharts.css'

type Day = { label: string; passed: number; total: number }
type Series = {
  renderSelection?: (day: number) => ReactNode
  label: string
  days: Day[]
  onSelect?: (index: number) => void
}

// All rows use the same calendar, including empty days.
type Props = Series | { series: Series[]; heading: ReactNode; caption: string }
type Pin = { label: string; index: number }
const describe = (day: Day) =>
  day.label +
  ' · ' +
  (day.total ? day.passed + ' passed · ' + (day.total - day.passed) + ' failed' : 'No results')

export function ReliabilityStrip(props: Props) {
  const rows = 'series' in props ? props.series : [props]
  const calendar = rows[0]?.days
  if (!calendar?.length) return null
  return (
    <Comparison
      key={calendar[0].label + calendar.length}
      rows={rows}
      heading={'heading' in props ? props.heading : null}
      caption={'caption' in props ? props.caption : ''}
    />
  )
}

function Comparison({ rows, heading, caption }: { rows: Series[]; heading: ReactNode; caption: string }) {
  const { transition } = useControlMotion()
  const [preview, point] = useState<number | null>(null)
  const [pin, lock] = useState<Pin | null>(null)
  const selected = pin && rows.find((row) => row.label === pin.label && row.days[pin.index]?.total)
  const at = selected && pin ? pin.index : preview
  const calendar = rows[0].days
  const cursor = useChartCursor(at == null ? null : (at + 0.5) / calendar.length)
  const date = at == null ? null : calendar[at]?.label
  function inspect(index: number | null) {
    lock(null)
    point(index)
  }
  function toggle(row: Series, index: number) {
    if (!row.days[index]?.total) return
    point(null)
    if (pin?.label === row.label && pin.index === index) lock(null)
    else {
      lock({ label: row.label, index })
      row.onSelect?.(index)
    }
  }
  return (
    <div
      className="ds-reliability-group"
      onKeyDown={(e) => {
        if (e.key === 'Escape') inspect(null)
      }}
    >
      {heading && (
        <div className="ds-reliability-head">
          {heading}
          <motion.small animate={{ opacity: date ? 1 : 0.8 }} transition={transition} data-active={!!date}>
            {date ?? caption}
          </motion.small>
          {selected && pin && (
            <div className="ds-reliability-action">{selected.renderSelection?.(pin.index)}</div>
          )}
        </div>
      )}
      <div
        className="ds-reliability-rows"
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget)) point(null)
        }}
        onPointerMove={(e) => {
          if (selected || e.pointerType === 'touch') return
          const rect = e.currentTarget.getBoundingClientRect()
          point(indexAt(rect, e.clientX, calendar.length))
        }}
        onPointerLeave={() => point(null)}
      >
        {rows.map((row) => (
          <Strip
            key={row.label}
            row={row}
            at={at}
            cursor={cursor}
            pinned={!!selected}
            active={row === selected}
            inspect={inspect}
            toggle={toggle}
            standalone={!heading}
          />
        ))}
      </div>
      {!heading && pin && selected?.renderSelection?.(pin.index)}
    </div>
  )
}

function indexAt(box: DOMRect, x: number, n: number) {
  return Math.max(0, Math.min(n - 1, Math.floor(((x - box.left) * n) / box.width)))
}

function Strip({
  row,
  at,
  cursor,
  active,
  pinned,
  inspect,
  toggle,
  standalone,
}: {
  row: Series
  at: number | null
  cursor: ReturnType<typeof useChartCursor>
  active: boolean
  pinned: boolean
  inspect: (index: number | null) => void
  toggle: (row: Series, index: number) => void
  standalone: boolean
}) {
  const reveal = useChartReveal()
  const emphasis = useChartEmphasis()
  const { transition } = useControlMotion()
  const { label, days } = row
  const n = days.length
  if (!n) return null
  const i = Math.min(at ?? n - 1, n - 1)
  const day = days[i]
  const measured = days.filter((d) => d.total)
  const total = measured.reduce((s, d) => s + d.total, 0)
  const passed = measured.reduce((s, d) => s + d.passed, 0)
  const result = day.total ? day.passed + '/' + day.total + ' passed' : 'No results'
  return (
    <motion.div className="ds-illos ds-reliability" data-pinned={active} {...reveal}>
      <div className="ds-reliability-label">
        <strong>{label}</strong>
        <span>{total ? Number(((100 * passed) / total).toFixed(1)) + '% passed' : 'No results'}</span>
      </div>
      <motion.div
        {...emphasis}
        onFocus={(e) => {
          if (!pinned && e.currentTarget.matches(':focus-visible')) inspect(i)
        }}
        role="slider"
        tabIndex={0}
        aria-label={label + ' by day'}
        aria-valuemin={0}
        aria-valuemax={n - 1}
        aria-valuenow={i}
        aria-valuetext={describe(day) + (active ? ' · Pinned' : '')}
        onClick={(e) => toggle(row, indexAt(e.currentTarget.getBoundingClientRect(), e.clientX, n))}
        onKeyDown={(e) => {
          const next = { Home: 0, End: n - 1, ArrowLeft: i - 1, ArrowRight: i + 1 }[e.key]
          if (next != null) {
            e.preventDefault()
            inspect(Math.min(n - 1, Math.max(0, next)))
          }
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            toggle(row, i)
          }
        }}
      >
        <ShaderField
          redrawOn={cursor.redrawOn}
          to={days.map((d) => (d.total ? 1 - d.passed / d.total : -1))}
          field={({ x, y, w, h, t, v }) => {
            const day = Math.min(n - 1, Math.floor((x * n) / w))
            const failed = v[day]
            if (failed < 0) return 0
            const up = Math.abs(y / h - 0.5) * 2
            const near = cursor.opacity.get() * glow(x - cursor.position.get() * w, 9)
            const beat = 0.36 + 0.06 * Math.sin(x * 0.07 - t * 0.9) + 0.05 * Math.sin(x * 0.31 + t * 0.6)
            return failed > 0
              ? -(0.8 + near * 0.3) * soft(1, 0.5 + 0.25 * failed, up)
              : beat * soft(0.75, 0.3, up) + near * 0.8 * soft(1, 0.7, up)
          }}
        />
        <motion.i
          aria-hidden
          style={{ left: cursor.left, opacity: cursor.opacity }}
          data-locked={at == null ? undefined : pinned}
        />
      </motion.div>
      <div className="ds-reliability-summary">
        <small>
          {passed} of {total} passed<span> · {measured.length} days with results</span>
        </small>
        <motion.small
          className="ds-reliability-result"
          data-outcome={!day.total ? 'empty' : day.passed === day.total ? 'pass' : 'fail'}
          initial={false}
          animate={{ opacity: at == null ? 0 : 1 }}
          transition={transition}
        >
          {at != null && (standalone ? describe(day) : result)}
        </motion.small>
      </div>
    </motion.div>
  )
}
