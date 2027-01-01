import { useId } from 'react'
import { motion } from 'motion/react'
import { useChartSweep } from './ChartMotion'
import { useControlMotion } from './motion'
import { PlotProbe } from './PlotProbe'

type Props = {
  label: string
  history: number[]
  projection: { label: string; value: number; low?: number; high?: number }[]
  scaleMax?: number
  guide: number | null
  format: (n: number) => string
}

export function ProjectionChart({ label, history, projection, guide, scaleMax = 0, format }: Props) {
  const id = useId()
  const sweep = useChartSweep()
  const { transition } = useControlMotion()
  const peak =
    Math.max(1, scaleMax, guide ?? 0, ...history, ...projection.map((p) => p.high ?? p.value)) * 1.12
  const hit = guide != null ? projection.findIndex((p) => p.value >= guide) : -1
  const marks = projection.map(({ label, value, low, high }, i) => ({
    x: (i + 1) / projection.length,
    y: 1 - value / peak,
    detail:
      label +
      ' · ' +
      format(value) +
      ' projected' +
      (low != null && high != null ? ' (' + format(low) + '–' + format(high) + ')' : '') +
      ' · ' +
      format(history[i]) +
      ' in selected period by day ' +
      (i + 1),
  }))
  const path = (values: number[]) =>
    'M0 200 ' +
    values.map((n, i) => 'L' + ((i + 1) * 600) / values.length + ' ' + 200 * (1 - n / peak)).join(' ')
  const projected = path(projection.map((p) => p.value))
  const band = projection.every((p) => p.high != null && p.low != null)
    ? path(projection.map((p) => p.high!)) +
      ' ' +
      projection
        .map((p, i) => 'L' + ((i + 1) * 600) / projection.length + ' ' + 200 * (1 - p.low! / peak))
        .reverse()
        .join(' ') +
      ' Z'
    : null
  if (!marks.length) return null
  return (
    <div className="ds-probe-chart">
      <PlotProbe
        label={label}
        horizontal
        marks={marks}
        scale={[1, 0.75, 0.5, 0.25, 0].map((t) => format(peak * t))}
        fallback="Solid line shows the projection. Dashed line shows the selected period."
      >
        <motion.svg
          width="100%"
          height="100%"
          viewBox="0 0 600 200"
          preserveAspectRatio="none"
          aria-hidden
          {...sweep(0)}
        >
          <defs>
            <pattern id={id} patternUnits="userSpaceOnUse" width="6" height="6">
              <circle cx="3" cy="3" r="1.6" fill="var(--plot-ink)" opacity=".55" />
            </pattern>
          </defs>
          {band && (
            <motion.path
              initial={false}
              animate={{ d: band }}
              transition={transition}
              fill="var(--plot-ink)"
              fillOpacity=".23"
            />
          )}
          <motion.path
            initial={false}
            animate={{ d: projected + ' L600 200 Z' }}
            fill={'url(#' + id + ')'}
            transition={transition}
          />
          <motion.path
            initial={false}
            animate={{ d: projected }}
            transition={transition}
            strokeWidth="2"
            stroke="var(--plot-ink)"
            fill="none"
            vectorEffect="non-scaling-stroke"
          />
          <motion.path
            initial={false}
            animate={{ d: path(history) }}
            transition={transition}
            strokeWidth="1.5"
            stroke="var(--secondary)"
            strokeDasharray="4 4"
            fill="none"
            vectorEffect="non-scaling-stroke"
          />
        </motion.svg>
        {guide != null && (
          <motion.div
            className="ds-probe-limit"
            initial={false}
            animate={{ top: 100 * (1 - guide / peak) + '%' }}
            transition={transition}
          >
            <span>Guide · {format(guide)}</span>
          </motion.div>
        )}
        {hit >= 0 && guide != null && (
          <motion.i
            className="ds-probe-hit"
            aria-hidden
            initial={false}
            animate={{ left: 100 * marks[hit].x + '%', top: 100 * (1 - guide / peak) + '%' }}
            transition={transition}
          />
        )}
        <div className="ds-probe-axis">
          <span>{projection[0].label}</span>
          <span>{projection[Math.floor(projection.length / 2)].label}</span>
          <span>{projection.at(-1)?.label}</span>
        </div>
      </PlotProbe>
    </div>
  )
}
