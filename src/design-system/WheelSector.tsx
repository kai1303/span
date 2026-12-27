import { motion } from 'motion/react'
import { useControlMotion } from './motion'
import { wheelArc, wheelPoint, wheelRadius } from './wheelGeometry'
import type { RadarFocus } from './useRadarFocus'

const steps = ['#2e766b', '#389885', '#54bda4', '#73e4c7', '#98f6e0']
type Props = {
  label: string
  value?: number
  marker?: number
  index: number
  count: number
  control?: RadarFocus
}

export function WheelSector({ label, value, marker, index, count, control }: Props) {
  const { transition, reduced } = useControlMotion()
  const selected = control?.active === index
  const at = wheelPoint(index, count, 155)
  const lift = wheelPoint(index, count, selected && !reduced ? 4 : 0)
  const lines = label.includes(' ') && label.length > 12 ? label.split(' ') : [label]
  const mark = marker == null ? undefined : wheelArc(index, count, wheelRadius(marker), 17)
  return (
    <g data-active={control && selected} {...control?.pointer(index)}>
      {/* Keep the hit region fixed as the five visible levels move together. */}
      <path d={wheelArc(index, count, 100)} stroke="transparent" strokeWidth={120} fill="none" />
      <motion.g
        pointerEvents="none"
        initial={false}
        animate={{ ...lift, opacity: control?.active !== undefined && !selected ? 0.7 : 1 }}
        transition={transition}
      >
        {steps.map((color, j) => (
          <path
            key={j}
            d={wheelArc(index, count, wheelRadius(j + 1), 6)}
            fill="none"
            stroke={value != null && value > j ? color : 'var(--wheel-track)'}
            strokeWidth={15}
          />
        ))}
        {mark && (
          <g fill="none" strokeLinecap="round">
            <path d={mark} stroke="var(--pane)" strokeWidth={8} />
            <path d={mark} stroke="var(--wheel-mark)" strokeWidth={4.5} />
          </g>
        )}
        <motion.path
          d={wheelArc(index, count, 139, 10)}
          stroke="var(--wheel-accent)"
          fill="none"
          strokeWidth={2.5}
          strokeLinecap="round"
          initial={false}
          animate={{ opacity: selected ? 1 : 0 }}
          transition={transition}
        />
      </motion.g>
      <text
        x={at.x}
        y={at.y}
        dy={lines.length > 1 ? '-0.25em' : '0.35em'}
        textAnchor={Math.abs(at.x) < 1 ? 'middle' : at.x < 0 ? 'end' : 'start'}
      >
        {lines.map((line, j) => (
          <tspan key={j} x={at.x} dy={j ? '1.15em' : 0}>
            {line}
          </tspan>
        ))}
      </text>
    </g>
  )
}
