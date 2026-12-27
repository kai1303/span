import { useId } from 'react'
import { scaleLinear } from 'd3-scale'
import { area, line } from 'd3-shape'
import { motion } from 'motion/react'
import { ChartFrame, ChartLegend } from './frame'
import { numericDomain } from './geometry'
import { chartPalette, formatNumber, type ChartProps, type ChartSeries, type ChartPoint } from './types'

export type LineChartProps = ChartProps & {
  series: readonly ChartSeries[]
  formatX?: (value: number) => string
  zeroBaseline?: boolean
  missingLabel?: string
}
function SeriesChart({
  series,
  formatX = formatNumber,
  formatValue = formatNumber,
  zeroBaseline = false,
  filled = false,
  missingLabel = 'No data',
  ...props
}: LineChartProps & { filled?: boolean }) {
  const clip = useId()
  const usable = series.map((s) => ({
    ...s,
    points: s.points
      .filter((p) => Number.isFinite(p.x))
      .slice()
      .sort((a, b) => a.x - b.x),
  }))
  const points = usable
    .flatMap((s) => s.points)
    .filter((p): p is ChartPoint & { y: number } => p.y !== null && Number.isFinite(p.y))
  return (
    <>
      <ChartFrame
        {...props}
        headers={['Series', 'Period', 'Value']}
        rows={usable.flatMap((s) =>
          s.points.map((p) => [
            s.label,
            p.label ?? formatX(p.x),
            p.y === null || !Number.isFinite(p.y) ? missingLabel : formatValue(p.y),
          ]),
        )}
      >
        {({ width, height, visible, transition, mark, emphasized }) => {
          const left = 52,
            right = width - 18,
            top = 16,
            bottom = height - 38
          const x = scaleLinear(numericDomain(usable.flatMap((s) => s.points.map((p) => p.x))), [left, right])
          const y = scaleLinear(
            numericDomain(
              points.map((p) => p.y),
              zeroBaseline || filled,
            ),
            [bottom, top],
          ).nice(4)
          const path = line<ChartPoint>()
            .defined((p) => p.y !== null && Number.isFinite(p.y))
            .x((p) => x(p.x))
            .y((p) => y(p.y!))
          const fill = area<ChartPoint>()
            .defined((p) => p.y !== null && Number.isFinite(p.y))
            .x((p) => x(p.x))
            .y0(y(0))
            .y1((p) => y(p.y!))
          return (
            <>
              <defs>
                <clipPath id={clip}>
                  <rect
                    x={left - 5}
                    y={top - 5}
                    width={Math.max(0, right - left + 10)}
                    height={bottom - top + 10}
                  />
                </clipPath>
              </defs>
              {y.ticks(4).map((t) => (
                <g key={t} className="ar-chart-axis">
                  <line x1={left} x2={right} y1={y(t)} y2={y(t)} />
                  <text x={left - 8} y={y(t) + 4} textAnchor="end">
                    {formatValue(t)}
                  </text>
                </g>
              ))}
              {x.ticks(Math.max(2, Math.floor(width / 140))).map((t) => (
                <text key={t} className="ar-chart-tick" x={x(t)} y={height - 12} textAnchor="middle">
                  {formatX(t)}
                </text>
              ))}
              <g clipPath={`url(#${clip})`}>
                {usable.map((s, i) => {
                  const color = s.color ?? chartPalette[i % chartPalette.length]
                  return (
                    <g key={s.id}>
                      {filled && (
                        <motion.path
                          d={fill(s.points) ?? ''}
                          fill={color}
                          initial={{ opacity: 0 }}
                          animate={{ opacity: visible ? 0.12 : 0 }}
                          transition={transition}
                        />
                      )}
                      <motion.path
                        d={path(s.points) ?? ''}
                        fill="none"
                        stroke={color}
                        strokeWidth={2}
                        initial={{ pathLength: 0 }}
                        animate={{ pathLength: visible ? 1 : 0 }}
                        transition={{ ...transition, duration: transition.duration ? 0.8 : 0 }}
                      />
                      {s.points
                        .filter((p) => p.y !== null && Number.isFinite(p.y))
                        .map((p, j) => (
                          <motion.g
                            key={`${p.x}-${j}`}
                            {...mark(
                              `${s.id}:${p.x}:${j}`,
                              `${s.label}, ${p.label ?? formatX(p.x)}: ${formatValue(p.y!)}`,
                            )}
                          >
                            <circle cx={x(p.x)} cy={y(p.y!)} r={8} fill="transparent" />
                            <motion.circle
                              initial={false}
                              animate={{
                                cx: x(p.x),
                                cy: y(p.y!),
                                opacity: visible ? 1 : 0,
                                r: emphasized(`${s.id}:${p.x}:${j}`) ? 5 : 3,
                              }}
                              fill={color}
                              stroke="var(--pane)"
                              strokeWidth={1.5}
                              transition={transition}
                            />
                          </motion.g>
                        ))}
                    </g>
                  )
                })}
              </g>
            </>
          )
        }}
      </ChartFrame>
      <ChartLegend
        items={usable.map((s, i) => ({
          label: s.label,
          color: s.color ?? chartPalette[i % chartPalette.length]!,
        }))}
      />
    </>
  )
}
export function LineChart(props: LineChartProps) {
  return <SeriesChart {...props} />
}
export function AreaChart(props: LineChartProps) {
  return <SeriesChart {...props} filled />
}
