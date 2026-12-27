import { useId } from 'react'
import { motion } from 'motion/react'
import { useControlMotion } from './motion'
import { radarShape } from './radarGeometry'

type Props = { values: (number | undefined)[]; max: number; active: number }

export function RadarPairPlot({ values, max, active }: Props) {
  const gradient = useId()
  const { points, complete, path } = radarShape(values, max)
  const { transition } = useControlMotion()
  return (
    <g pointerEvents="none">
      <defs>
        <linearGradient id={gradient} x1="0" y1="0" x2="0.2" y2="1">
          <stop stopColor="var(--rp-ink)" stopOpacity=".38" />
          <stop offset="1" stopColor="var(--rp-ink)" stopOpacity=".08" />
        </linearGradient>
      </defs>
      <path
        d={path}
        fill={complete ? 'url(#' + gradient + ')' : 'none'}
        stroke="var(--rp-ink)"
        strokeWidth={2.2}
        strokeLinejoin="round"
      />
      {points.map((point, i) => {
        if (!point) return null
        const selected = active === i
        return (
          <g key={i} transform={'translate(' + point.x + ' ' + point.y + ')'}>
            {!complete && (
              <path
                d={'M0 0L' + (186 - point.x) + ',' + (134 - point.y)}
                stroke="var(--rp-ink)"
                strokeOpacity=".56"
                strokeWidth="2.5"
              />
            )}
            <motion.circle
              fill="var(--rp-ink)"
              initial={false}
              animate={{ r: selected ? 12 : 3, opacity: selected ? 0.25 : 0 }}
              transition={transition}
            />
            <motion.circle
              stroke={selected ? 'var(--rp-ink)' : 'var(--pane)'}
              fill={selected ? 'var(--text)' : 'var(--rp-ink)'}
              initial={false}
              animate={{ r: selected ? 5.5 : complete ? 3.4 : 4.4, strokeWidth: selected ? 2.8 : 1.3 }}
              transition={transition}
            />
          </g>
        )
      })}
    </g>
  )
}
