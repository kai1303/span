import { motion } from 'motion/react'
import { useChartSweep } from './ChartMotion'
import { PlotProbe } from './PlotProbe'

type Props = {
  label: string
  points: { time: number; value: number; detail: string }[]
  start: number
  end: number
  threshold: number
  format: (value: number) => string
  selected: number | null
  onSelect: (index: number | null) => void
}
const date = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' })

export function AttemptPlot({ label, points, start, end, threshold, format, selected, onSelect }: Props) {
  const sweep = useChartSweep()
  const peak = points.reduce((n, p) => Math.max(n, p.value), 1) * 1.08
  const thresholdY = 100 * (1 - threshold / peak) + '%'
  const marks = points.map(({ time, value, detail }) => ({
    x: (time - start) / Math.max(1, end - start),
    y: 1 - value / peak,
    detail: detail + (value > threshold ? ' · Above p95' : ''),
  }))
  return (
    <div className="ds-probe-chart">
      <PlotProbe
        label={label}
        marks={marks}
        scale={[1, 0.75, 0.5, 0.25, 0].map((t) => format(peak * t))}
        selected={selected}
        onSelect={onSelect}
        fallback="Each dot is one attempt. Select a dot to inspect its session."
      >
        <motion.svg width="100%" height="100%" aria-hidden {...sweep(0)}>
          {marks.map(({ x, y }, i) => (
            <circle
              key={i}
              cx={100 * x + '%'}
              cy={100 * y + '%'}
              r={points[i].value > threshold ? 3 : 2.2}
              opacity={points[i].value > threshold ? 0.95 : 0.7}
              fill={points[i].value > threshold ? 'var(--warning)' : 'var(--plot-ink)'}
            />
          ))}
        </motion.svg>
        <div className="ds-probe-limit" style={{ top: thresholdY }}>
          <span>p95 · {format(threshold)}</span>
        </div>
        <div className="ds-probe-axis">
          {[start, (start + end) / 2, end].map((t, i) => (
            <span key={i}>{date.format(t)}</span>
          ))}
        </div>
      </PlotProbe>
    </div>
  )
}
