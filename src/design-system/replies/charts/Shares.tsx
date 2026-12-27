import { scaleLinear } from 'd3-scale'
import { motion } from 'motion/react'
import { ChartFrame, ChartLegend } from './frame'
import { waffleCounts } from './geometry'
import { chartPalette, formatNumber, type ChartProps, type ChartDatum } from './types'

export function SegmentedBarChart({
  data,
  formatValue = formatNumber,
  ...props
}: ChartProps & { data: readonly ChartDatum[] }) {
  const valid = data.filter((d) => Number.isFinite(d.value) && d.value > 0)
  return (
    <>
      <ChartFrame
        {...props}
        height={props.height ?? 64}
        headers={['Category', 'Value']}
        rows={valid.map((d) => [d.label, formatValue(d.value)])}
      >
        {({ width, height, visible, transition, mark }) => {
          const total = valid.reduce((sum, d) => sum + d.value, 0),
            x = scaleLinear([0, total || 1], [0, width])
          let offset = 0
          return valid.map((d, i) => {
            const start = offset
            offset += d.value
            return (
              <motion.g key={d.id} {...mark(d.id, `${d.label}: ${formatValue(d.value)}`)}>
                <motion.rect
                  initial={false}
                  animate={{ attrX: x(start), width: visible ? Math.max(0, x(d.value) - 2) : 0 }}
                  y={8}
                  height={height - 16}
                  rx={4}
                  fill={d.color ?? chartPalette[i % chartPalette.length]}
                  transition={transition}
                />
              </motion.g>
            )
          })
        }}
      </ChartFrame>
      <ChartLegend
        items={valid.map((d, i) => ({
          label: d.label,
          color: d.color ?? chartPalette[i % chartPalette.length]!,
        }))}
      />
    </>
  )
}

export function WaffleChart({
  data,
  formatValue = formatNumber,
  ...props
}: ChartProps & { data: readonly ChartDatum[] }) {
  const valid = data.filter((d) => Number.isFinite(d.value) && d.value > 0),
    counts = waffleCounts(valid.map((d) => d.value))
  return (
    <>
      <ChartFrame
        {...props}
        className={`ar-chart-waffle ${props.className ?? ''}`}
        height={props.height ?? 180}
        headers={['Category', 'Value']}
        rows={valid.map((d) => [d.label, formatValue(d.value)])}
      >
        {({ width, height, visible, transition, mark, emphasized }) => {
          const columns = width < 420 ? 10 : 20,
            rows = 100 / columns,
            gap = 8,
            cell = Math.max(
              1,
              Math.min((width - (columns - 1) * gap) / columns, (height - (rows - 1) * gap) / rows),
            ),
            left = (width - (columns * cell + (columns - 1) * gap)) / 2
          let offset = 0
          return valid.map((d, i) => {
            const start = offset,
              active = emphasized(d.id)
            offset += counts[i]!
            return (
              <motion.g
                key={d.id}
                {...mark(d.id, `${d.label}: ${formatValue(d.value)}`)}
                data-waffle-active={active || undefined}
              >
                {Array.from({ length: counts[i]! }, (_, j) => {
                  const n = start + j,
                    x = left + (n % columns) * (cell + gap),
                    y = Math.floor(n / columns) * (cell + gap)
                  return (
                    <motion.rect
                      key={n}
                      x={x}
                      y={y}
                      width={cell}
                      height={cell}
                      rx={2}
                      fill={d.color ?? chartPalette[i % chartPalette.length]}
                      style={{ transformBox: 'fill-box', transformOrigin: 'center' }}
                      initial={{ opacity: 0, scale: 1 }}
                      animate={{ opacity: visible ? 1 : 0, scale: active ? 1.2 : 1 }}
                      transition={{
                        ...transition,
                        delay: transition.duration ? n * 0.006 : 0,
                        scale: { ...transition, duration: transition.duration ? 0.16 : 0, delay: 0 },
                      }}
                    />
                  )
                })}
              </motion.g>
            )
          })
        }}
      </ChartFrame>
      <ChartLegend
        items={valid.map((d, i) => ({
          label: d.label,
          color: d.color ?? chartPalette[i % chartPalette.length]!,
        }))}
      />
    </>
  )
}
