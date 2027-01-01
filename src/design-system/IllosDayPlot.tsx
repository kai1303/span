// Adapted from Illos free Area chart and Funnel chart. See Illos-LICENSE.txt.
import { AnimatePresence, motion, useTransform } from 'motion/react'
import { useChartCursor, useChartEmphasis } from './ChartMotion'
import { useRef, type KeyboardEvent, type PointerEvent } from 'react'

import { EDGE, along, cap, dot, lines, resample, trail, under } from './illosShape'

import { ShaderField, glow } from './IllosField'

/** What someone looks at: one day, or the first and the last of a few. */
export type Cut = [from: number, to: number] | null
export type DayChartProps = {
  /** One number a day, the oldest first. The land stands on zero: a day below that is drawn flat. */
  values: (number | null)[]
  /** The same days one period earlier, for the dashed line. */
  before?: (number | null)[] | null
  /** Optional second series on the same axis, with its own aligned comparison. */
  companion?: { values: (number | null)[]; before?: (number | null)[] | null }
  /** Use each calendar day as a vertex when the time window stays fixed. */
  exactDays?: boolean
  pinDay?: boolean
  /** The top of the axis. */
  top: number
  /** Writes a number beside the axis. */
  mark: (n: number) => string
  /** Names a day under the chart. */
  name: (day: number) => string
  /** The days that are picked, by dragging. */
  cut: Cut
  onCut: (cut: Cut) => void
  /** The day under the pointer. */
  here: number | null
  onHere: (day: number | null) => void
  /** What it is a chart of, and what it says now, for screen readers. */
  label: string
  interval?: string
  says: string
  /** The height of the plot. */
  className?: string
}

const HIGH = 0.94

/** A line over days with slivers under it. Point at one, drag over a few, or use the arrow keys, with Shift for more than one. */
export function DayChart({
  values,
  before,
  companion,
  exactDays,
  pinDay,
  top,
  mark,
  name,
  cut,
  onCut,
  interval = 'day',
  here,
  onHere,
  label,
  says,
  className = '',
}: DayChartProps) {
  const from = useRef<number | null>(null)
  const days = values.length
  const empty = !days
  const last = Math.max(1, days - 1)
  const [a, b] = cut ? [Math.min(...cut), Math.max(...cut)] : here === null ? [last, last] : [here, here]
  const some = cut !== null || here !== null
  const cursor = useChartCursor(some ? a / last : null, some ? b / last : null)
  const tagLeft = useTransform(() => {
    const center = (cursor.position.get() + cursor.end.get()) / 2
    const margin = cursor.position.get() === cursor.end.get() ? 0.14 : 0.3
    return Math.max(margin, Math.min(1 - margin, center)) * 100 + '%'
  })
  // A common sample count lets variable windows morph. Fixed windows can keep exact peaks and zeroes.
  const N = exactDays ? Math.max(2, days) : 96
  const drawn = (list: (number | null)[]) => {
    const heights = list.map((v, i) => (Math.max(0, v ?? list[i - 1] ?? list[i + 1] ?? 0) / top) * HIGH)
    return N === heights.length ? heights : resample(heights, N)
  }
  // What it was compared with stays drawn while it fades.
  const then = useRef<number[]>(Array.from({ length: N }, () => 0))
  if (before) then.current = drawn(before)
  // Keep the companion series at the same offset after a period switch.
  else if (then.current.length !== N) then.current = Array(N).fill(0)
  const otherThen = useRef<number[]>([])
  if (companion?.before) otherThen.current = drawn(companion.before)
  else if (otherThen.current.length !== N) otherThen.current = Array(N).fill(0)
  const otherStart = N * 2 + 1
  const priorStart = otherStart + N + 1

  // Counted back from the last day, so that it always has its name.
  const step = Math.ceil(last / 4)
  const ticks = empty
    ? []
    : Array.from({ length: Math.floor((days - 1) / step) + 1 }, (_, i) => days - 1 - i * step).map((i) => ({
        at: i / last,
        name: name(i),
      }))
  const tag = some && !empty ? (a === b ? name(a) : `${name(a)} to ${name(b)}`) : null

  const emphasis = useChartEmphasis()
  const priorCut = useRef<Cut>(null)
  function toggleDay(i: number, previous: Cut) {
    const clear = previous?.[0] === i && previous[1] === i
    onCut(clear ? null : [i, i])
    if (clear) onHere(null)
  }
  const day = (e: PointerEvent) => {
    const r = e.currentTarget.getBoundingClientRect()
    return Math.max(0, Math.min(days - 1, Math.round(((e.clientX - r.left) / r.width) * (days - 1))))
  }
  const keys = (e: KeyboardEvent) => {
    if (e.key === 'Escape') return [onCut(null), onHere(null)]
    const now = cut?.[1] ?? here ?? days - 1
    if (pinDay && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault()
      return toggleDay(now, cut)
    }
    const to = { ArrowLeft: now - 1, ArrowRight: now + 1, Home: 0, End: days - 1 }[e.key]
    if (to === undefined || empty) return
    e.preventDefault()
    const i = Math.max(0, Math.min(days - 1, to))
    onCut(e.shiftKey ? [cut?.[0] ?? now, i] : null)
    onHere(i)
  }

  return (
    <div className="ds-illos-plot">
      <div className="ds-illos-axis" aria-hidden>
        {lines(top).map((f) => (
          <span key={f} style={{ top: 100 * (1 - f * HIGH) + '%' }}>
            {mark(f * top)}
          </span>
        ))}
      </div>
      <motion.div
        {...emphasis}
        onFocus={(e) => {
          if (!empty && !cut && e.currentTarget.matches(':focus-visible')) onHere(days - 1)
        }}
        role="slider"
        tabIndex={0}
        aria-label={`${label}, by ${interval}`}
        aria-valuemin={0}
        aria-valuemax={Math.max(0, days - 1)}
        aria-valuenow={cut?.[1] ?? here ?? days - 1}
        aria-valuetext={says}
        onKeyDown={keys}
        onPointerDown={(e) => {
          if (empty) return
          e.currentTarget.setPointerCapture(e.pointerId)
          from.current = day(e)
          priorCut.current = cut
          onHere(day(e))
        }}
        onPointerMove={(e) => {
          if (empty) return
          const i = day(e)
          if (from.current !== null) {
            if (i !== from.current || cut) onCut([from.current, i])
          } else if (!cut && e.pointerType === 'mouse') onHere(i)
        }}
        onPointerUp={(e) => {
          if (from.current === day(e)) {
            if (pinDay) toggleDay(from.current, priorCut.current)
            else onCut(null)
          }
          from.current = null
        }}
        onPointerCancel={() => (from.current = null)}
        // A finger leaves the moment it lifts: the day it tapped stays.
        onPointerLeave={(e) => e.pointerType === 'mouse' && from.current === null && onHere(null)}
        onBlur={() => onHere(null)}
        className="ds-illos-range"
      >
        <div style={{ marginInline: -EDGE }}>
          <ShaderField
            redrawOn={cursor.redrawOn}
            field={(s) => {
              const wide = s.w - 2 * EDGE
              const k = (s.x - EDGE) / wide
              if (k < 0 || k > 1 || empty || values[Math.round(k * last)] == null) return 0
              const lo = cursor.position.get() * wide
              const hi = cursor.end.get() * wide
              const on = cursor.opacity.get()
              // One day alone would be a hair: the light around it fades instead.
              const near =
                hi - lo < 3 ? glow(k * wide - lo, 34) : Number(k * wide >= lo - 2 && k * wide <= hi + 2)
              return under(s, along(s.v, k, N), 1 - on * (1 - near))
            }}
            over={(pen) => {
              if (empty) return
              const { ctx, v, w, h, colour } = pen
              const lo = cursor.position.get()
              const hi = cursor.end.get()
              const on = cursor.opacity.get()
              const x = (k: number) => EDGE + k * (w - 2 * EDGE)
              const now = (k: number) => along(v, k, N)
              // Missing measurements leave gaps, including in the prior-period line.
              function clip(list: DayChartProps['values']) {
                if (!list.includes(null)) return
                ctx.beginPath()
                list.forEach((value, i) => {
                  if (value != null) ctx.rect(x((i - 0.5) / last), 0, (w - 2 * EDGE) / last, h)
                })
                ctx.clip()
              }
              ctx.save()
              clip(values)
              cap(pen, now, N, x(0), x(1))
              ctx.restore()
              function line(
                list: DayChartProps['values'] | null | undefined,
                offset: number,
                ink: string,
                alpha: number,
                dashed: boolean,
              ) {
                if (alpha <= 0.02) return
                ctx.save()
                if (list) clip(list)
                trail(pen, (k) => along(v, k, N, offset), N, x(0), x(1))
                ctx.lineJoin = 'round'
                ctx.globalAlpha = alpha
                ctx.lineWidth = 4
                ctx.strokeStyle = colour('--illos-ground') || colour('--card')
                ctx.stroke()
                if (dashed) ctx.setLineDash([3, 5])
                ctx.globalAlpha = dashed ? alpha * 0.7 : alpha
                ctx.lineWidth = dashed ? 1.5 : 2
                ctx.strokeStyle = colour(ink)
                ctx.stroke()
                ctx.restore()
              }
              line(before, N + 1, companion ? '--r2' : '--ink', v[N], true)
              if (companion) {
                line(companion.before, priorStart, '--illos-secondary', v[priorStart - 1], true)
                line(companion.values, otherStart, '--illos-secondary', 1, false)
              }
              ctx.fillStyle = colour('--ink')
              ctx.globalAlpha = on * 0.55
              for (const k of [lo, hi]) ctx.fillRect(x(k) - 0.5, 0, 1, h)
              function marker(i: number, k: number) {
                if (values[i] != null) dot(pen, x(k), (1 - now(k)) * h)
                if (companion?.values[i] != null) {
                  dot(pen, x(k), (1 - along(v, k, N, otherStart)) * h, '--illos-secondary')
                }
              }
              ctx.globalAlpha = on * Math.min(1, Math.max(0, hi - lo) * 40)
              if (ctx.globalAlpha > 0.02) marker(Math.round(lo * last), lo)
              ctx.globalAlpha = on
              if (on > 0) marker(Math.round(hi * last), hi)
              // Fade the resting endpoint separately, never slide it across the plot.
              ctx.globalAlpha = 1 - on
              if (on < 1) marker(days - 1, 1)
            }}
            to={[
              ...drawn(values),
              before ? 1 : 0,
              ...then.current,
              ...(companion
                ? [...drawn(companion.values), companion.before ? 1 : 0, ...otherThen.current]
                : []),
            ]}
            className={className}
          />
        </div>
      </motion.div>
      <div className="ds-illos-ticks" aria-hidden>
        {ticks.map((tick) => (
          <span
            key={tick.at}
            style={{
              left: 100 * tick.at + '%',
              transform: 'translateX(-' + (tick.at > 0.9 ? 100 : tick.at < 0.1 ? 0 : 50) + '%)',
            }}
          >
            {tick.name}
          </span>
        ))}
        <AnimatePresence>
          {tag && (
            <motion.b
              style={{ left: tagLeft }}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={emphasis.transition}
            >
              {tag}
            </motion.b>
          )}
        </AnimatePresence>
      </div>
    </div>
  )
}
