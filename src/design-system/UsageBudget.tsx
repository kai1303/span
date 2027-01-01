import { useEffect, useId, useState, type PointerEvent } from 'react'
import { motion } from 'motion/react'
import { ChevronsUpDown, RotateCcw } from 'lucide-react'
import { Button, Toggle, Field, Input } from './primitives'
import { useChartCursor, usePlotEntrance } from './ChartMotion'
import { useControlMotion } from './motion'
import './usageBudget.css'

type Point = {
  label: string
  values: number[]
  partial?: boolean
  daily?: number | null
  dailyPartial?: boolean
}
type Props = {
  label: string
  unit: string
  renderSelection?: (category: number) => React.ReactNode
  renderDaySelection?: (day: number) => React.ReactNode
  categories: string[]
  points: Point[]
  onGuideChange?: (guide: number | null) => void
  baseline: number | null
  format: (value: number) => string
}
const sum = (values: number[]) => values.reduce((a, b) => a + b, 0)
const total = (p: Point) => sum(p.values)
const clamp = (n: number) => Math.max(0, Math.min(1, n))

/** Cumulative measured values. The comparison line never changes the underlying data. */
export function UsageBudget({
  label,
  unit,
  categories,
  points,
  baseline,
  onGuideChange,
  format,
  renderSelection,
  renderDaySelection,
}: Props) {
  const { ref, ready } = usePlotEntrance()
  const { reduced } = useControlMotion()
  const id = useId()
  const [hover, point] = useState<number | null>(null)
  const [cursor, move] = useState<number | null>(null)
  const [pinned, pin] = useState<number | null>(null)
  const [selected, choose] = useState<number | null>(null)
  const [preview, previewCategory] = useState<number | null>(null)
  const [custom, adjust] = useState<number | null>(null)
  const [enabled, toggle] = useState(baseline != null && baseline > 0)
  // Day indexes are local to a date window. Keep the guide and category preferences.
  const windowKey = points.length + ':' + points[0]?.label
  const [windowStart, resetWindow] = useState(windowKey)
  const inspected = hover ?? cursor ?? pinned
  const marker = useChartCursor(
    inspected == null || windowStart !== windowKey ? null : (inspected + 0.5) / points.length,
  )
  const max = Math.max(1, points.length ? total(points[points.length - 1]) : 0, baseline ?? 0)
  const ceiling = Math.ceil(max * 1.25)
  const limit = Math.min(ceiling, custom ?? (baseline || max))
  useEffect(() => onGuideChange?.(enabled ? limit : null), [enabled, limit, onGuideChange])
  if (windowStart !== windowKey) {
    resetWindow(windowKey)
    point(null)
    move(null)
    pin(null)
    return null
  }
  const last = points.length - 1
  if (last < 0) return null
  function toggleDay(day: number) {
    if (!renderDaySelection) return
    point(null)
    move(null)
    choose(null)
    pin(day === pinned ? null : day)
  }
  const i = inspected ?? last
  const item = points[i]
  const category = preview ?? selected
  const inactiveOpacity = category === selected ? 0.17 : 0.6
  const crossed = points.find((p) => total(p) >= limit)
  const note = crossed
    ? (crossed.partial ? 'Reached by ' : 'Reached ') + crossed.label
    : points[last].partial
      ? 'Partial usage'
      : format(limit - total(points[last])) + ' left'
  const setLimit = (n: number) => adjust(Math.max(1, Math.min(ceiling, Math.round(n))))
  const unitStep = Math.max(1, 10 ** Math.floor(Math.log10(ceiling / 100)))
  const drag = (event: PointerEvent<HTMLButtonElement>) => {
    const rect = event.currentTarget.parentElement!.getBoundingClientRect()
    setLimit(ceiling * clamp((rect.bottom - event.clientY) / rect.height))
  }
  function readout(p: Point) {
    const exact = (n: number) => n.toLocaleString('en-US')
    const part = category == null ? 'Total' : categories[category]
    const count = category == null ? total(p) : p.values[category]
    const cumulative = part + ' through ' + p.label + ' · ' + exact(count) + (p.partial ? ' (partial)' : '')
    if (inspected == null || category != null || p.daily === undefined) return cumulative
    const daily = p.daily == null ? 'No measurement' : exact(p.daily) + ' daily'
    return (
      p.label +
      ' · ' +
      daily +
      (p.dailyPartial ? ' (partial)' : '') +
      ' · ' +
      exact(count) +
      ' cumulative' +
      (p.partial ? ' (partial)' : '')
    )
  }
  return (
    <div
      className="ds-budget"
      role="group"
      aria-label={label}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          pin(null)
          choose(null)
          previewCategory(null)
        }
      }}
    >
      <div className="ds-budget-lead">
        <div>
          <strong>{format(total(points[last]))}</strong> {unit}
          <div>{inspected == null && category == null ? 'Total through ' + item.label : readout(item)}</div>
        </div>
        {enabled && <span data-over={!!crossed}>{note}</span>}
      </div>
      <div
        ref={ref}
        className="ds-budget-plot"
        style={{ '--limit': (100 * limit) / ceiling + '%' } as React.CSSProperties}
      >
        <svg width="100%" height="100%" aria-hidden="true" preserveAspectRatio="none" viewBox="0 0 540 210">
          <defs>
            <pattern id={id} patternUnits="userSpaceOnUse" width="6" height="7">
              <rect width="3.5" height="5" fill="white" />
            </pattern>
            <mask id={id + '-dots'}>
              <rect width="540" height="210" fill={'url(#' + id + ')'} />
            </mask>
          </defs>
          <g mask={'url(#' + id + '-dots)'}>
            {points.map((p, j) => {
              const dx = 540 / points.length
              let y = 210
              return (
                <motion.g
                  key={p.label}
                  style={{ transformOrigin: 'center bottom', transformBox: 'fill-box' }}
                  initial={reduced ? false : { scaleY: 0 }}
                  animate={{ scaleY: ready ? 1 : 0 }}
                  transition={{
                    duration: reduced ? 0 : 0.52,
                    delay: reduced ? 0 : (j / points.length) * 0.32,
                  }}
                  opacity={inspected == null || i === j ? 1 : 0.42}
                >
                  {p.values.map((value, k) => {
                    const height = (210 * value) / ceiling
                    y -= height
                    return (
                      <rect
                        key={k}
                        x={j * dx}
                        y={y}
                        height={height}
                        width={dx > 10 ? dx - 4 : dx}
                        fill={'var(--part' + k + ')'}
                        opacity={category == null || category === k ? 1 : inactiveOpacity}
                      />
                    )
                  })}
                  {enabled && total(p) > limit && (
                    <rect
                      x={j * dx}
                      y={y}
                      width={dx > 10 ? dx - 4 : dx}
                      height={(210 * (total(p) - limit)) / ceiling}
                      fill="var(--warning)"
                    />
                  )}
                </motion.g>
              )
            })}
          </g>
        </svg>
        <motion.i
          className="ds-budget-marker"
          aria-hidden="true"
          style={{ left: marker.left, opacity: marker.opacity }}
        />
        <Input
          type="range"
          min={0}
          max={last}
          value={i}
          aria-label={label + ' by day'}
          aria-valuetext={readout(item)}
          onClick={(e) => {
            const box = e.currentTarget.getBoundingClientRect()
            toggleDay(Math.min(last, Math.floor(clamp((e.clientX - box.left) / box.width) * points.length)))
          }}
          onChange={(e) => {
            point(null)
            move(Number(e.currentTarget.value))
          }}
          onPointerMove={(e) => {
            if (pinned != null) return
            const box = e.currentTarget.getBoundingClientRect()
            point(Math.min(last, Math.floor(clamp((e.clientX - box.left) / box.width) * points.length)))
          }}
          onPointerLeave={() => point(null)}
          onFocus={(e) => {
            if (e.currentTarget.matches(':focus-visible')) move(i)
          }}
          onBlur={() => move(null)}
          onKeyDown={(e) => {
            if (renderDaySelection && (e.key === 'Enter' || e.key === ' ')) {
              e.preventDefault()
              toggleDay(i)
            }
            if (e.key === 'Escape') {
              point(null)
              move(null)
            }
          }}
        />
        {enabled && (
          <Button
            variant="quiet"
            className="ds-budget-handle"
            role="slider"
            aria-label="Budget target"
            aria-orientation="vertical"
            aria-valuenow={limit}
            aria-valuemin={1}
            aria-valuemax={ceiling}
            aria-valuetext={limit.toLocaleString('en-US') + ' ' + unit}
            style={{ bottom: (100 * limit) / ceiling + '%' }}
            onPointerDown={(e) => {
              point(null)
              move(null)
              e.currentTarget.setPointerCapture(e.pointerId)
            }}
            onPointerMove={(e) => {
              if (e.currentTarget.hasPointerCapture(e.pointerId)) drag(e)
            }}
            onKeyDown={(e) => {
              const changes = {
                ArrowUp: limit + unitStep,
                ArrowRight: limit + unitStep,
                ArrowDown: limit - unitStep,
                ArrowLeft: limit - unitStep,
                End: ceiling,
                Home: 1,
              }
              if (Object.hasOwn(changes, e.key)) {
                e.preventDefault()
                setLimit(changes[e.key as keyof typeof changes])
              }
            }}
          >
            <ChevronsUpDown /> {format(limit)}
          </Button>
        )}
      </div>
      <div className="ds-budget-scale">
        <span>{points[0].label}</span>
        <span>{points[Math.floor(last / 2)].label}</span>
        <span>{points[last].label}</span>
      </div>
      <div className="ds-budget-parts" role="group" aria-label={label + ' breakdown'}>
        {categories.map((name, j) => (
          <Button
            key={name}
            variant="quiet"
            aria-label={name + ', ' + points[last].values[j].toLocaleString('en-US') + ' ' + unit}
            aria-pressed={selected === j}
            data-lit={category === j}
            onPointerEnter={() => previewCategory(j)}
            onPointerLeave={() => previewCategory(null)}
            onFocus={() => previewCategory(j)}
            onBlur={() => previewCategory(null)}
            onClick={() => {
              pin(null)
              choose(selected === j ? null : j)
              previewCategory(null)
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                choose(null)
                previewCategory(null)
              }
            }}
          >
            <span>
              <i style={{ background: 'var(--part' + j + ')' }} />
              {name}
            </span>
            <strong>{format(points[last].values[j])}</strong>
          </Button>
        ))}
      </div>
      {selected != null && renderSelection?.(selected)}
      {pinned != null && renderDaySelection?.(pinned)}
      <div className="ds-budget-controls">
        <Field>
          <Toggle checked={enabled} onChange={(e) => toggle(e.currentTarget.checked)} />
          Budget guide
        </Field>
        <span>
          {enabled
            ? custom != null
              ? 'Custom target'
              : baseline
                ? 'Previous period'
                : 'Current total'
            : 'Off'}
        </span>
        {custom != null && enabled && (
          <Button variant="quiet" aria-label="Reset budget target" onClick={() => adjust(null)}>
            <RotateCcw />
          </Button>
        )}
      </div>
    </div>
  )
}
