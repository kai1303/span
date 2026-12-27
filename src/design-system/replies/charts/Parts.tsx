import { arc, pie } from 'd3-shape'
import { motion } from 'motion/react'
import { ChartFrame, ChartLegend, shortLabel } from './frame'
import { chartPalette, formatNumber, type ChartDatum, type ChartProps } from './types'

type CategoryProps = ChartProps & { data: readonly ChartDatum[] }
const palette = (index: number) => chartPalette[index % chartPalette.length]!
const positive = (d: ChartDatum) => Number.isFinite(d.value) && d.value > 0

export function PieChart({
  data,
  donut = false,
  formatValue = formatNumber,
  ...props
}: CategoryProps & { donut?: boolean }) {
  const values = data.filter(positive)
  const max = values.reduce((largest, d) => Math.max(largest, d.value), 0)
  const slices = pie<ChartDatum>()
    .sort(null)
    .value((d) => d.value / max)(values)
  const share = (index: number) => {
    const slice = slices[index]!
    return formatNumber(((slice.endAngle - slice.startAngle) * 100) / (2 * Math.PI)) + '%'
  }
  return (
    <>
      <ChartFrame
        {...props}
        height={props.height ?? 280}
        headers={['Category', 'Value']}
        rows={values.map((d) => [d.label, formatValue(d.value)])}
      >
        {({ width, height, visible, transition, mark }) => {
          const radius = Math.max(1, Math.min(width, height) / 2 - 6)
          const path = arc<(typeof slices)[number]>()
            .outerRadius(radius)
            .innerRadius(donut ? radius * 0.58 : 0)
          return (
            <g transform={`translate(${width / 2},${height / 2})`}>
              {slices.map((slice, i) => {
                const d = slice.data
                const gap =
                  slices.length === 1 ? 0 : Math.min(2 / radius, (slice.endAngle - slice.startAngle) * 0.12)
                return (
                  <motion.g key={d.id} {...mark(d.id, `${d.label}: ${formatValue(d.value)} (${share(i)})`)}>
                    <motion.path
                      initial={{ opacity: 0 }}
                      animate={{ opacity: visible ? 1 : 0 }}
                      transition={transition}
                      d={
                        path({
                          ...slice,
                          startAngle: slice.startAngle + gap / 2,
                          endAngle: slice.endAngle - gap / 2,
                        }) ?? ''
                      }
                      fill={d.color ?? palette(i)}
                    />
                  </motion.g>
                )
              })}
            </g>
          )
        }}
      </ChartFrame>
      <ChartLegend
        items={values.map((d, i) => ({
          label: `${d.label} · ${share(i)}`,
          color: d.color ?? palette(i),
        }))}
      />
    </>
  )
}

export function FunnelChart({ data, formatValue = formatNumber, ...props }: CategoryProps) {
  const values = data.filter(positive)
  const max = values.reduce((largest, d) => Math.max(largest, d.value), 0)
  return (
    <ChartFrame
      {...props}
      height={Math.max(props.height ?? 280, 40 * values.length)}
      headers={['Category', 'Value']}
      rows={values.map((d) => [d.label, formatValue(d.value)])}
    >
      {({ width, height, visible, transition, mark }) => {
        const pad = Math.min(150, width * 0.25),
          x = width / 2,
          step = height / values.length
        const radius = (d: ChartDatum) => (x - pad) * (d.value / max)
        const chars = Math.max(1, Math.floor((pad - 10) / 7))
        return values.map((d, i) => {
          const a = radius(d),
            b = radius(values[i + 1] ?? d),
            top = i * step + 2,
            bottom = (i + 1) * step - 2,
            mid = (top + bottom) / 2 + 4
          return (
            <motion.g key={d.id} {...mark(d.id, `${d.label}: ${formatValue(d.value)}`)}>
              <motion.path
                initial={{ opacity: 0 }}
                animate={{ opacity: visible ? 1 : 0 }}
                transition={transition}
                fill={d.color ?? palette(i)}
                d={`M${x - a},${top}H${x + a}L${x + b},${bottom}H${x - b}Z`}
              />
              <text className="ar-chart-tick" x={pad - 8} y={mid} textAnchor="end">
                {shortLabel(d.label, chars)}
              </text>
              <text className="ar-chart-tick" x={width - pad + 8} y={mid}>
                {shortLabel(formatValue(d.value), chars)}
              </text>
            </motion.g>
          )
        })
      }}
    </ChartFrame>
  )
}
