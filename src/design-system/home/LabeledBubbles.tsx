import { useLayoutEffect, useRef, useState, useId } from 'react'
import { motion } from 'motion/react'
import { useControlMotion } from '../motion'
import { useChartReveal } from '../ChartMotion'
import { color } from './chartTheme'
import { bubbleAxes, bubbleLayout } from './bubbleLayout'
import type { Bubbles } from './ComparisonCharts'

export function LabeledBubbles({ data, label, xLabel, yLabel, markers, percent }: Bubbles) {
  const id = useId()
  const ref = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(640)
  useLayoutEffect(() => {
    const el = ref.current!
    const update = () => setWidth(Math.max(200, Math.floor(el.getBoundingClientRect().width)))
    update()
    const observer = new ResizeObserver(update)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  const { transition, reduced } = useControlMotion()
  const reveal = useChartReveal()
  const detailed = markers?.some((m) => m.detail)
  const layout = bubbleLayout(data, width, !!percent, detailed ? 132 : 0)
  const { left, right, bottom, height, xTicks, yTicks } = layout
  const active = markers?.findIndex((m) => m.lit) ?? -1
  const axes = active >= 0 ? bubbleAxes(layout, data[active], active, width, !!percent) : null
  const activeColor = markers?.[active]?.color ?? color(active % 5)
  const fmt = (n: number) => n.toLocaleString('en-US', { notation: 'compact', maximumFractionDigits: 2 })
  return (
    <motion.div className="hm-chart hm-labeled-bubbles" ref={ref} role="group" aria-label={label} {...reveal}>
      <svg viewBox={`0 0 ${width} ${height}`} width={width} height={height}>
        <g aria-hidden fill="var(--muted)" fontSize="11">
          <text x={0} y={11}>
            {yLabel}
          </text>
          <text x={width} y={bottom + 55} textAnchor="end">
            {xLabel}
          </text>
          {yTicks.map((t) => (
            <g key={t.value}>
              <line x1={left} x2={right} y1={t.at} y2={t.at} stroke="var(--edge)" strokeDasharray="2 4" />
              <text
                opacity={axes && Math.abs(t.at - axes.y) < 18 ? 0 : 1}
                x={left - 8}
                y={t.at + 4}
                textAnchor="end"
              >
                {fmt(t.value)}
                {percent ? '%' : ''}
              </text>
            </g>
          ))}
          {xTicks.map((t) => (
            <g key={t.value}>
              <text
                opacity={axes && Math.abs(t.at - axes.center) < axes.xWidth / 2 + 19 ? 0 : 1}
                x={t.at}
                y={bottom + 31}
                textAnchor="middle"
              >
                {fmt(t.value)}
              </text>
            </g>
          ))}
        </g>
        <defs>
          <mask id={id + '-guide'} maskUnits="userSpaceOnUse" x={0} y={0} width={width} height={height}>
            <rect width={width} height={height} fill="white" />
            {layout.points.map(({ box, x, y, r }, i) => (
              <g key={i} fill="black">
                <rect x={box.left} y={box.top} width={box.width} height={box.height} />
                <circle cx={x} cy={y} r={r + 3} />
              </g>
            ))}
          </mask>
        </defs>
        <g mask={`url(#${id}-guide)`} pointerEvents="none" strokeDasharray="3 4" fill="none">
          {layout.points.map(({ x, y }, i) => {
            const lit = active === i
            const guide = { initial: false as const, transition, x1: x, y1: y }
            return (
              <g key={data[i].label} stroke={markers?.[i].color ?? color(i % 5)} className="hm-bubble-guides">
                <motion.line {...guide} y2={y} animate={{ x2: lit ? left : x, opacity: lit ? 0.8 : 0 }} />
                <motion.line {...guide} x2={x} animate={{ y2: lit ? bottom : y, opacity: lit ? 0.8 : 0 }} />
              </g>
            )
          })}
        </g>
        {axes && (
          <motion.g
            key={data[active].label}
            aria-hidden
            pointerEvents="none"
            className="hm-bubble-values"
            fill={activeColor}
            fontSize={11}
            fontWeight={600}
            textAnchor="middle"
            initial={reduced ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={transition}
          >
            <rect x={0} y={axes.y - 10} width={axes.yWidth} height={20} rx={5} opacity=".15" />
            <text x={axes.yWidth / 2} y={axes.y + 4}>
              {axes.yValue}
            </text>
            <rect
              x={axes.center - axes.xWidth / 2}
              y={bottom + 18}
              width={axes.xWidth}
              height={20}
              rx={5}
              opacity=".15"
            />
            <text x={axes.center} y={bottom + 32}>
              {axes.xValue}
            </text>
          </motion.g>
        )}
        {layout.points.map(({ x, y, r, box, anchorX, anchorY, leader }, i) => {
          const p = data[i],
            m = markers?.[i]
          if (!m) return null
          const ink = m.color ?? color(i % 5)
          const pattern = id + '-dots-' + i
          return (
            <motion.g
              key={p.label}
              role="button"
              tabIndex={0}
              className="hm-bubble"
              aria-label={m.description ?? p.label}
              aria-pressed={!!m.selected}
              initial={false}
              animate={{ opacity: active === -1 || m.lit ? 1 : 0.53 }}
              transition={transition}
              onPointerEnter={() => m.preview?.(true)}
              onPointerLeave={() => m.preview?.(false)}
              onFocus={(e) => {
                if (e.currentTarget.matches(':focus-visible')) m.preview?.(true, 'keyboard')
              }}
              onBlur={() => m.preview?.(false, 'keyboard')}
              onClick={m.choose}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault()
                  m.choose()
                }
              }}
            >
              <defs>
                <pattern id={pattern} width="4.5" height="4.5" patternUnits="userSpaceOnUse">
                  <circle cx="2.25" cy="2.25" r="1.45" fill={ink} />
                </pattern>
              </defs>
              {!leader && (
                <line
                  x1={x}
                  y1={y}
                  x2={box.left + box.width / 2}
                  y2={box.top + box.height / 2}
                  stroke="transparent"
                  strokeWidth={24}
                />
              )}
              {leader && (
                <line
                  x1={x}
                  y1={y}
                  x2={anchorX}
                  y2={anchorY}
                  stroke={ink}
                  opacity=".55"
                  pointerEvents="none"
                />
              )}
              <circle cx={x} cy={y} r={Math.max(13, r + 3)} fill="transparent" />
              <motion.g
                pointerEvents="none"
                initial={reduced ? false : { opacity: 0 }}
                whileInView={{ opacity: 1 }}
                viewport={{ once: true }}
                transition={{ duration: reduced ? 0 : 0.32, delay: reduced ? 0 : Math.min(0.15, i * 0.045) }}
              >
                <motion.circle
                  cx={x}
                  cy={y}
                  initial={false}
                  animate={{ r: m.lit && !reduced ? r + 2 : r, fillOpacity: m.lit ? 0.24 : 0.13 }}
                  transition={transition}
                  fill={ink}
                  stroke={ink}
                  strokeOpacity=".65"
                />
                <motion.circle
                  className="hm-bubble-dots"
                  cx={x}
                  cy={y}
                  initial={false}
                  animate={{ r: m.lit && !reduced ? r + 2 : r }}
                  transition={transition}
                  fill={`url(#${pattern})`}
                />
              </motion.g>
              <motion.circle
                pointerEvents="none"
                className="hm-bubble-ring"
                cx={x}
                cy={y}
                fill="none"
                stroke={ink}
                strokeWidth={1.5}
                initial={false}
                animate={{ r: r + (m.lit ? 6 : 2), opacity: m.lit || m.selected ? 1 : 0 }}
                transition={transition}
              />
              <foreignObject x={box.left} y={box.top} width={box.width} height={box.height}>
                <div
                  className="hm-bubble-label"
                  style={{ textAlign: box.left > x ? 'left' : box.left + box.width < x ? 'right' : 'center' }}
                >
                  <div>{p.label}</div>
                  <motion.span
                    key={m.lit && m.detail ? 'detail' : 'summary'}
                    className={m.lit && m.detail ? 'hm-bubble-detail' : undefined}
                    initial={reduced ? false : { opacity: 0.35 }}
                    animate={{ opacity: 1 }}
                    transition={transition}
                    style={{ color: ink }}
                  >
                    {m.lit && m.detail ? m.detail : m.text}
                  </motion.span>
                </div>
              </foreignObject>
            </motion.g>
          )
        })}
      </svg>
    </motion.div>
  )
}
