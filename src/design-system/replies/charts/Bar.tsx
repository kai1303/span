import { scaleBand, scaleLinear } from 'd3-scale'
import { motion } from 'motion/react'
import { ChartFrame, shortLabel } from './frame'
import { numericDomain } from './geometry'
import { chartPalette, formatNumber, type ChartProps, type ChartDatum } from './types'

export function BarChart({
  data,
  horizontal = false,
  formatValue = formatNumber,
  ...props
}: ChartProps & { data: readonly ChartDatum[]; horizontal?: boolean }) {
  const values = data.filter((d) => Number.isFinite(d.value))
  return (
    <ChartFrame
      {...props}
      height={props.height ?? (horizontal ? Math.max(180, values.length * 42 + 32) : 280)}
      headers={['Category', 'Value']}
      rows={values.map((d) => [d.label, formatValue(d.value)])}
    >
      {({ width, height, visible, transition, mark }) => {
        const left = horizontal ? Math.min(150, width * 0.38) : 48,
          right = width - 20,
          bottom = height - 36,
          top = 12
        const band = scaleBand(
          values.map((d) => d.id),
          horizontal ? [top, bottom] : [left, right],
        ).padding(0.3)
        const value = scaleLinear(
          numericDomain(
            values.map((d) => d.value),
            true,
          ),
          horizontal ? [left, right] : [bottom, top],
        ).nice(4)
        const baseline = value(0)
        return (
          <>
            {value
              .ticks(4)
              .filter((t) => !values.every((d) => Number.isInteger(d.value)) || Number.isInteger(t))
              .map((t) => (
                <g key={t} className="ar-chart-axis">
                  {horizontal ? (
                    <>
                      <line x1={value(t)} x2={value(t)} y1={top} y2={bottom} />
                      <text x={value(t)} y={height - 12} textAnchor="middle">
                        {formatValue(t)}
                      </text>
                    </>
                  ) : (
                    <>
                      <line x1={left} x2={right} y1={value(t)} y2={value(t)} />
                      <text x={left - 8} y={value(t) + 4} textAnchor="end">
                        {formatValue(t)}
                      </text>
                    </>
                  )}
                </g>
              ))}
            {values.map((d, i) => {
              const pos = band(d.id)!
              const extent = Math.abs(value(d.value) - baseline)
              const x = horizontal ? Math.min(baseline, value(d.value)) : pos
              const y = horizontal ? pos : Math.min(baseline, value(d.value))
              return (
                <motion.g key={d.id} {...mark(d.id, `${d.label}: ${formatValue(d.value)}`)}>
                  <motion.rect
                    initial={false}
                    animate={{
                      width: horizontal ? (visible ? extent : 0) : band.bandwidth(),
                      height: horizontal ? band.bandwidth() : visible ? extent : 0,
                      attrX: horizontal ? (visible ? x : baseline) : x,
                      attrY: horizontal ? y : visible ? y : baseline,
                    }}
                    transition={{ ...transition, delay: visible && transition.duration ? i * 0.035 : 0 }}
                    fill={d.color ?? chartPalette[0]}
                    rx={3}
                  />
                  <text
                    className="ar-chart-label"
                    x={horizontal ? left - 10 : pos + band.bandwidth() / 2}
                    y={horizontal ? pos + band.bandwidth() / 2 + 4 : height - 12}
                    textAnchor={horizontal ? 'end' : 'middle'}
                  >
                    {shortLabel(
                      d.label,
                      horizontal ? Math.floor(left / 7) : Math.max(4, Math.floor(band.step() / 7)),
                    )}
                  </text>
                </motion.g>
              )
            })}
          </>
        )
      }}
    </ChartFrame>
  )
}
