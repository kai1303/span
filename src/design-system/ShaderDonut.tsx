import { useState, type MouseEvent } from 'react'
import { motion } from 'motion/react'
import { useControlMotion } from './motion'
import { Button } from './primitives'
import { useChartReveal } from './ChartMotion'
import { ShaderField, churn, type Spot, type Pen } from './IllosField'
import './illos-charts.css'
import './shaderCharts.css'

type Props = {
  label: string
  data: { key: string; label: string; value: number; color: string }[]
  compact?: boolean
  formatValue?: (n: number) => string
  renderSelection?: (key: string) => React.ReactNode
  onSelect?: (key: string) => void
}

const LegendItem = motion.create(Button)
const smallGrid = [3.4, 4, 3] as const
const grid = [4.6, 7, 5.6] as const
const tau = 2 * Math.PI
const defaultFormat = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format

function part(x: number, y: number, weights: ArrayLike<number>, count: number) {
  let angle = (Math.atan2(x, -y) / tau + 1) % 1
  for (let i = 0; i < count; i++) {
    angle -= weights[i]
    if (angle < 0) return i
  }
  return -1
}

export function ShaderDonut({ label, data, onSelect, compact, renderSelection, formatValue }: Props) {
  const format = formatValue ?? defaultFormat
  const accessible = formatValue ?? ((n: number) => n.toLocaleString('en-US'))
  const reveal = useChartReveal()
  const { transition } = useControlMotion()
  const [hover, point] = useState('')
  const [focus, focusPart] = useState('')
  const [pinned, pin] = useState('')
  const current = hover || focus || pinned
  const active = data.find((d) => d.key === current)
  const count = data.length
  const total = data.reduce((sum, d) => sum + d.value, 0)
  const weights = data.map((d) => (total ? d.value / total : 0))
  function pick(key: string) {
    if (!key) return
    point('')
    focusPart('')
    pin(pinned === key ? '' : key)
    onSelect?.(key)
  }
  function sliceAt(e: MouseEvent<HTMLDivElement>) {
    const box = e.currentTarget.getBoundingClientRect()
    const x = (e.clientX - box.left) / box.width - 0.5
    const y = (e.clientY - box.top) / box.height - 0.5
    const radius = Math.hypot(x, y)
    return radius < 0.28 || radius > 0.5 ? '' : (data[part(x, y, weights, count)]?.key ?? '')
  }
  function light({ x, y, w, h, t, v }: Spot) {
    const dx = x - w / 2,
      dy = y - h / 2
    const r = Math.hypot(dx, dy)
    if (r < w * 0.28 - 4 || r > w / 2) return 0
    const i = part(dx, dy, v, count)
    if (i < 0) return 0
    const lift = v[count + i]
    const dim = v[count * 2] - lift
    return 0.72 - dim * 0.48 + lift * 0.25 + (churn(x * 0.045 + t * 0.18, y * 0.04 - t * 0.22) - 0.5) * 0.6
  }
  // Tint the slivers with the same series colours as the neighbouring bar chart.
  function trim({ ctx, w, h, v }: Pen) {
    ctx.translate(w / 2, h / 2)
    let start = -Math.PI / 2
    const mask = new Path2D()
    const arcs = data.map((d, i) => {
      const end = start + tau * v[i]
      const gap = v[i] >= 1 ? 0 : Math.min(0.016, v[i] * 0.5)
      const from = start + gap,
        to = end - gap
      start = end
      const radius = w * 0.46 + (compact ? 1 : 4) * v[count + i]
      const path = new Path2D()
      if (to > from) {
        path.arc(0, 0, radius, from, to)
        path.arc(0, 0, w * 0.29, to, from, true)
        path.closePath()
        mask.addPath(path)
      }
      return { path, radius, from, to, color: d.color }
    })
    ctx.globalCompositeOperation = 'destination-in'
    ctx.fill(mask)
    ctx.globalCompositeOperation = 'source-atop'
    for (const arc of arcs) {
      ctx.fillStyle = arc.color
      ctx.fill(arc.path)
    }
    ctx.globalCompositeOperation = 'source-over'
    ctx.lineWidth = 1.8
    arcs.forEach(({ radius, from, to, color }, i) => {
      if (to <= from) return
      ctx.globalAlpha = 1 - 0.65 * (v[count * 2] - v[count + i])
      ctx.strokeStyle = color
      ctx.beginPath()
      ctx.arc(0, 0, radius, from, to)
      ctx.stroke()
    })
  }
  if (compact)
    return (
      <span className="ds-illos ds-mini-donut" aria-hidden="true" onPointerLeave={() => point('')}>
        <ShaderField
          grid={smallGrid}
          field={light}
          over={trim}
          to={[...weights, ...data.map((d) => Number(d === active)), Number(!!active)]}
        />
        <span>
          {data.map((d) => (
            <motion.span
              key={d.key}
              onPointerEnter={() => point(d.key)}
              onPointerLeave={() => point('')}
              initial={false}
              animate={{ opacity: !active || active === d ? 1 : 0.55 }}
              transition={transition}
            >
              <i style={{ background: d.color }} />
              {d.label} <b>{format(d.value)}</b>
            </motion.span>
          ))}
        </span>
      </span>
    )
  const value = active?.value ?? total
  return (
    <motion.div
      className="ds-illos"
      role="group"
      aria-label={label}
      {...reveal}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          point('')
          pin('')
          focusPart('')
        }
      }}
    >
      <div className="ds-shader-donut">
        <div
          className="ds-shader-wheel"
          tabIndex={-1}
          onMouseMove={(e) => point(sliceAt(e))}
          onMouseLeave={() => point('')}
          onClick={(e) => {
            e.currentTarget.focus({ preventScroll: true })
            pick(sliceAt(e))
          }}
          style={{ cursor: hover ? 'pointer' : 'default' }}
        >
          <ShaderField
            grid={grid}
            field={light}
            over={trim}
            to={[...weights, ...data.map((d) => Number(d === active)), Number(!!active)]}
          />
          <div>
            <strong aria-label={accessible(value)}>{format(value)}</strong>
            <span>{active?.label ?? label}</span>
          </div>
        </div>
        <div className="ds-shader-key">
          {data.map((d, i) => {
            const percent =
              d.value && weights[i] < 0.0005 ? '<0.1%' : Math.round(weights[i] * 1000) / 10 + '%'
            return (
              <LegendItem
                key={d.key}
                initial={false}
                animate={{ opacity: !active || active === d ? 1 : 0.6 }}
                transition={transition}
                variant="quiet"
                disabled={!d.value}
                aria-pressed={d.key === pinned}
                data-lit={d === active}
                aria-label={d.label + ' · ' + accessible(d.value) + ' · ' + percent}
                onPointerEnter={() => point(d.key)}
                onPointerLeave={() => point('')}
                onFocus={() => {
                  point('')
                  focusPart(d.key)
                }}
                onBlur={() => focusPart('')}
                onClick={() => pick(d.key)}
              >
                <i style={{ color: d.color }} />
                <span>{d.label}</span>
                <strong>{format(d.value)}</strong>
                <small>{percent}</small>
              </LegendItem>
            )
          })}
        </div>
      </div>
      {pinned && data.some((d) => d.key === pinned && d.value) && renderSelection?.(pinned)}
    </motion.div>
  )
}
