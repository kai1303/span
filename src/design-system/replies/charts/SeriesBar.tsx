import { scaleBand, scaleLinear } from 'd3-scale'
import { motion } from 'motion/react'
import { ChartFrame, ChartLegend, shortLabel } from './frame'
import { numericDomain } from './geometry'
import { formatNumber, type ChartProps } from './types'
import { chartPalette } from './types'

const palette = (index: number) => chartPalette[index % chartPalette.length]!
export type BarGroup = { label: string; values: readonly number[] }
export function SeriesBarChart({
  labels,
  groups,
  stacked = false,
  horizontal = false,
  formatValue = formatNumber,
  ...props
}: ChartProps & {
  labels: readonly string[]
  groups: readonly BarGroup[]
  stacked?: boolean
  horizontal?: boolean
}) {
  const valid = groups.filter((g) => g.values.length === labels.length && g.values.every(Number.isFinite))
  const categories = valid.map((group) => {
    let positive = 0,
      negative = 0
    const bars = group.values.map((value) => {
      const start = stacked ? (value < 0 ? negative : positive) : 0
      const end = start + value
      if (value < 0) negative = end
      else positive = end
      return { start, end, value }
    })
    return { label: group.label, bars }
  })
  const rows = categories.flatMap((group) =>
    group.bars.map((bar, j) => [group.label, labels[j]!, formatValue(bar.value)]),
  )
  const height = Math.max(
    props.height ?? 280,
    horizontal ? categories.length * Math.max(42, stacked ? 0 : labels.length * 12) + 48 : 0,
  )
  return (
    <>
      <ChartFrame {...props} height={height} headers={['Category', 'Series', 'Value']} rows={rows}>
        {({ width, height, visible, transition, mark }) => {
          const left = horizontal ? Math.min(150, width * 0.38) : 48,
            right = width - 20,
            bottom = height - 36,
            top = 12
          const band = scaleBand(
            categories.map((_, i) => i),
            horizontal ? [top, bottom] : [left, right],
          ).padding(0.3)
          const scale = scaleLinear(
            numericDomain(
              categories.flatMap((g) => g.bars.map((b) => b.end)),
              true,
            ),
            horizontal ? [left, right] : [bottom, top],
          ).nice(4)
          const slot = band.bandwidth() / (stacked ? 1 : labels.length)
          const size = stacked ? slot : slot - Math.min(slot * 0.12, 2)
          return (
            <>
              {scale
                .ticks(4)
                .filter((t) => !valid.every((g) => g.values.every(Number.isInteger)) || Number.isInteger(t))
                .map((t) => (
                  <g key={t} className="ar-chart-axis">
                    {horizontal ? (
                      <>
                        <line x1={scale(t)} x2={scale(t)} y1={top} y2={bottom} />
                        <text x={scale(t)} y={height - 12} textAnchor="middle">
                          {formatValue(t)}
                        </text>
                      </>
                    ) : (
                      <>
                        <line x1={left} x2={right} y1={scale(t)} y2={scale(t)} />
                        <text x={left - 8} y={scale(t) + 4} textAnchor="end">
                          {formatValue(t)}
                        </text>
                      </>
                    )}
                  </g>
                ))}
              {categories.map((group, i) => {
                const pos = band(i)!
                return (
                  <g key={i}>
                    {group.bars.map(({ start, end, value }, j) => {
                      const offset = pos + (stacked ? 0 : j * slot)
                      const begin = Math.min(scale(start), scale(end)),
                        extent = Math.abs(scale(start) - scale(end))
                      return (
                        <motion.g
                          key={j}
                          {...mark(i + ':' + j, `${labels[j]}, ${group.label}: ${formatValue(value)}`)}
                        >
                          <motion.rect
                            x={horizontal ? begin : offset}
                            y={horizontal ? offset : begin}
                            width={horizontal ? extent : size}
                            height={horizontal ? size : extent}
                            fill={palette(j)}
                            rx={stacked ? 0 : 2}
                            initial={{ opacity: 0 }}
                            animate={{ opacity: visible ? 1 : 0 }}
                            transition={transition}
                          />
                        </motion.g>
                      )
                    })}
                    {(horizontal || i % Math.max(1, Math.ceil(36 / band.step())) === 0) && (
                      <text
                        className="ar-chart-tick"
                        x={horizontal ? left - 10 : pos + band.bandwidth() / 2}
                        y={horizontal ? pos + band.bandwidth() / 2 + 4 : height - 12}
                        textAnchor={horizontal ? 'end' : 'middle'}
                      >
                        {shortLabel(
                          group.label,
                          horizontal ? Math.floor(left / 7) : Math.max(4, Math.floor(band.step() / 7)),
                        )}
                      </text>
                    )}
                  </g>
                )
              })}
            </>
          )
        }}
      </ChartFrame>
      <ChartLegend items={labels.map((label, i) => ({ label, color: palette(i) }))} />
    </>
  )
}
