import { useId } from 'react'
import { scaleLinear, scalePoint } from 'd3-scale'
import { motion } from 'motion/react'
import { ChartFrame, shortLabel } from './frame'
import { numericDomain } from './geometry'
import { formatNumber, type ChartProps, type DifferenceDatum } from './types'

export function DifferenceChart({
  data,
  sort = 'category',
  improvement = 'increase',
  formatValue = formatNumber,
  ...props
}: ChartProps & {
  data: readonly DifferenceDatum[]
  sort?: 'category' | 'change'
  improvement?: 'increase' | 'decrease'
}) {
  const values = data.filter((d) => Number.isFinite(d.before) && Number.isFinite(d.after)).slice()
  if (sort === 'change') values.sort((a, b) => b.after - b.before - (a.after - a.before))
  const arrow = useId()
  return (
    <ChartFrame
      {...props}
      height={props.height ?? Math.max(180, values.length * 38 + 48)}
      headers={['Category', 'Before', 'After', 'Change']}
      rows={values.map((d) => [
        d.label,
        formatValue(d.before),
        formatValue(d.after),
        formatValue(d.after - d.before),
      ])}
    >
      {({ width, height, visible, transition, mark }) => {
        const left = Math.min(170, width * 0.4),
          right = width - 42,
          top = 26,
          bottom = height - 30
        const x = scaleLinear(numericDomain(values.flatMap((d) => [d.before, d.after])), [left, right]).nice(
          4,
        )
        const y = scalePoint(
          values.map((d) => d.id),
          [top, bottom],
        ).padding(0.5)
        return (
          <>
            <defs>
              <marker
                id={arrow}
                viewBox="0 0 8 8"
                refX="6"
                refY="4"
                markerWidth="5"
                markerHeight="5"
                orient="auto-start-reverse"
              >
                <path d="M0 0L8 4L0 8Z" fill="context-stroke" />
              </marker>
            </defs>
            {x.ticks(4).map((t) => (
              <g key={t} className="ar-chart-axis">
                <line x1={x(t)} x2={x(t)} y1={top - 10} y2={bottom + 10} />
                <text x={x(t)} y={12} textAnchor="middle">
                  {formatValue(t)}
                </text>
              </g>
            ))}
            {values.map((d) => {
              const delta = d.after - d.before,
                color =
                  delta === 0
                    ? 'var(--secondary)'
                    : (improvement === 'decrease' ? delta < 0 : delta > 0)
                      ? 'var(--positive)'
                      : 'var(--negative)'
              return (
                <motion.g
                  key={d.id}
                  {...mark(
                    d.id,
                    `${d.label}: ${formatValue(d.before)} to ${formatValue(d.after)}, change ${formatValue(delta)}`,
                  )}
                >
                  <motion.g initial={false} animate={{ y: y(d.id) }} transition={transition}>
                    <text x={left - 12} y={4} textAnchor="end" className="ar-chart-label">
                      {shortLabel(d.label, Math.floor((left - 15) / 7))}
                    </text>
                    <motion.line
                      initial={false}
                      animate={{ x1: x(d.before), x2: visible ? x(d.after) : x(d.before) }}
                      y1={0}
                      y2={0}
                      stroke={color}
                      strokeWidth={2}
                      markerEnd={delta ? `url(#${arrow})` : undefined}
                      transition={transition}
                    />
                    <circle
                      cx={x(d.before)}
                      cy={0}
                      r={4}
                      fill="var(--pane)"
                      stroke={color}
                      strokeWidth={1.5}
                    />
                    <text x={width - 4} y={4} textAnchor="end" fill={color} className="ar-chart-tick">
                      {delta > 0 ? '+' : ''}
                      {formatValue(delta)}
                    </text>
                  </motion.g>
                </motion.g>
              )
            })}
          </>
        )
      }}
    </ChartFrame>
  )
}
