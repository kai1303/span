import { motion } from 'motion/react'
import { useControlMotion } from './motion'
import { radarShape, sharedEdges } from './radarGeometry'
import { markerRadius, seriesStyle, type RadarSeries } from './radarSeries'

type Props = { series: RadarSeries[]; max: number; count: number; active?: number; layer?: string }

export function RadarPlot({ series, max, count, active, layer }: Props) {
  const { reduced } = useControlMotion()
  const duration = (seconds: number) => (reduced ? 0 : seconds)
  const shapes = series.map((s) =>
    radarShape(
      Array.from({ length: count }, (_, i) => s.values[i]),
      max,
    ),
  )
  const order = series
    .map((_, i) => i)
    .sort((a, b) => Number(!!series[b].dashed) - Number(!!series[a].dashed))
  const styles = series.map((s) => seriesStyle(s, layer))
  return (
    <g pointerEvents="none">
      {order.map((i) => {
        const { label, color, dashed } = series[i]
        const { path, complete } = shapes[i]
        return (
          <motion.path
            key={label}
            d={path}
            stroke={color}
            fill={complete && !dashed ? color : 'none'}
            strokeDasharray={dashed ? '3 4' : undefined}
            strokeLinejoin="round"
            initial={false}
            animate={styles[i]}
            transition={{ duration: duration(layer ? 0.16 : 0.18), ease: 'easeOut' }}
          />
        )
      })}
      {series.map(({ label, color, dashed }, i) => {
        if (dashed) return null
        const above = shapes.slice(i + 1).filter((_, j) => !series[i + 1 + j].dashed)
        const path = sharedEdges(
          shapes[i].points,
          above.map((shape) => shape.points),
        )
        return (
          path && (
            <motion.path
              key={label}
              d={path}
              fill="none"
              stroke={color}
              strokeDasharray="5 5"
              initial={false}
              animate={styles[i]}
              transition={{ duration: duration(0.16) }}
            />
          )
        )
      })}
      {series.map(({ label, color, dashed, solid }, i) => (
        <motion.g
          key={label}
          initial={false}
          animate={{ opacity: styles[i].opacity }}
          transition={{ duration: duration(layer ? 0.16 : 0.18) }}
        >
          {shapes[i].points.map((point, j) => {
            if (!point) return null
            const selected = j === active
            const radius = markerRadius(series, i, j, selected)
            return (
              <motion.circle
                key={j}
                cx={point.x}
                cy={point.y}
                stroke={color}
                fill={solid ? color : 'var(--pane)'}
                strokeWidth={selected ? 2 : 1.6}
                initial={false}
                animate={{
                  r: radius,
                  opacity: dashed && !selected ? 0 : active === undefined || selected ? 1 : 0.45,
                }}
                transition={{ duration: duration(active === undefined ? 0.18 : 0.12), ease: 'easeOut' }}
              />
            )
          })}
        </motion.g>
      ))}
    </g>
  )
}
