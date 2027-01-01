import { useState, type MouseEvent, type KeyboardEvent } from 'react'
import { motion } from 'motion/react'
import { ChartReadout, useChartCursor } from './ChartMotion'
import './plotProbe.css'

type Mark = { x: number; y: number; detail: string }
type Props = {
  label: string
  scale: string[]
  horizontal?: boolean
  marks: Mark[]
  selected?: number | null
  onSelect?: (index: number | null) => void
  fallback: string
  children: React.ReactNode
}

// One keyboard stop per plot. Resolve the closest mark in screen space even on narrow cards.
export function PlotProbe({
  label,
  scale,
  horizontal,
  marks,
  selected,
  onSelect,
  fallback,
  children,
}: Props) {
  const [hover, point] = useState<number | null>(null)
  const [focus, move] = useState<number | null>(null)
  const index = hover ?? focus ?? selected
  const mark = index == null ? null : marks[index]
  const x = useChartCursor(mark?.x ?? null)
  const y = useChartCursor(mark?.y ?? null)
  const last = marks.length - 1
  if (!marks.length) return null
  const cursor = mark && index != null ? index : 0
  function nearest(e: MouseEvent<HTMLDivElement>) {
    const box = e.currentTarget.getBoundingClientRect()
    const px = e.clientX - box.left
    const py = e.clientY - box.top
    let best = Infinity
    let hit = 0
    marks.forEach(({ x, y }, i) => {
      const d = (px - x * box.width) ** 2 + (horizontal ? 0 : (py - y * box.height) ** 2)
      if (d < best) {
        best = d
        hit = i
      }
    })
    return hit
  }
  function toggle(i: number) {
    onSelect?.(selected === i ? null : i)
    point(null)
    move(null)
  }
  function key(e: KeyboardEvent) {
    const next = {
      ArrowRight: cursor + 1,
      ArrowUp: cursor + 1,
      ArrowLeft: cursor - 1,
      ArrowDown: cursor - 1,
      Home: 0,
      End: last,
      PageUp: cursor + 10,
      PageDown: cursor - 10,
    }
    if (Object.hasOwn(next, e.key)) {
      e.preventDefault()
      point(null)
      move(Math.min(last, Math.max(0, next[e.key as keyof typeof next])))
    } else if (e.key === 'Escape') {
      move(null)
      point(null)
      onSelect?.(null)
    } else if (onSelect && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault()
      toggle(cursor)
    }
  }
  return (
    <>
      <div
        className="ds-probe"
        role="slider"
        aria-label={label}
        tabIndex={0}
        aria-valuemin={0}
        aria-valuemax={last}
        aria-valuenow={cursor}
        aria-valuetext={marks[cursor].detail}
        onFocus={(e) => {
          if (e.currentTarget.matches(':focus-visible')) move(selected ?? 0)
        }}
        onBlur={() => move(null)}
        onKeyDown={key}
        onPointerMove={(e) => point(nearest(e))}
        onPointerLeave={() => point(null)}
        onClick={(e) => {
          if (onSelect) toggle(nearest(e))
        }}
      >
        <div className="ds-probe-scale" aria-hidden>
          {scale.map((tick, i) => (
            <span key={i}>{tick}</span>
          ))}
        </div>
        {children}
        <motion.i aria-hidden className="ds-probe-rule" style={{ left: x.left, opacity: x.opacity }} />
        <motion.i
          aria-hidden
          className="ds-probe-mark"
          style={{ left: x.left, top: y.left, opacity: x.opacity }}
        />
      </div>
      <ChartReadout className="ds-probe-detail" active={!!mark}>
        {mark?.detail ?? fallback}
      </ChartReadout>
    </>
  )
}
