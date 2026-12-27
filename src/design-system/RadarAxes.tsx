import { motion } from 'motion/react'
import type { RadarFocus } from './useRadarFocus'
import { useControlMotion } from './motion'
import { radarPoint, radarSector, radarShape } from './radarGeometry'

type Props = {
  axes: string[]
  max: number
  focus?: RadarFocus
  scores?: (number | undefined)[]
}

export function RadarAxes({ axes, max, focus, scores }: Props) {
  const active = focus?.active
  const { reduced } = useControlMotion()
  const count = axes.length
  return (
    <>
      {Array.from({ length: max }, (_, i) => (
        <path
          key={i}
          d={
            radarShape(
              axes.map(() => i + 1),
              max,
            ).path
          }
          className="ds-radar-ring"
        />
      ))}
      {axes.map((axis, i) => {
        const outer = radarPoint(i, count, 104)
        const at = radarPoint(i, count, scores ? 123 : 118)
        const pointer = focus?.pointer(i)
        const lines = axis.length > 12 && axis.includes(' ') ? axis.split(' ') : [axis]
        return (
          <g
            key={axis}
            data-active={focus && active === i}
            {...pointer}
            onPointerLeave={scores && focus?.pinned === undefined ? undefined : pointer?.onPointerLeave}
          >
            <motion.path
              d={radarSector(i, count, max)}
              fill="var(--accent-icon)"
              initial={false}
              animate={{ fillOpacity: active === i ? 0.12 : 0 }}
              transition={{ duration: reduced ? 0 : 0.12 }}
            />
            <line x1={186} y1={134} x2={outer.x} y2={outer.y} pointerEvents="none" />
            <motion.line
              className="ds-radar-guide"
              x1={186}
              y1={134}
              x2={outer.x}
              y2={outer.y}
              pointerEvents="none"
              initial={false}
              animate={{ opacity: active === i ? 1 : 0 }}
              transition={{ duration: reduced ? 0 : active === undefined ? 0.18 : 0.12, ease: 'easeOut' }}
            />
            <text
              x={at.x}
              y={at.y}
              dy={lines.length > 1 ? '-0.2em' : '0.35em'}
              textAnchor={Math.abs(at.x - 186) < 1 ? 'middle' : at.x < 186 ? 'end' : 'start'}
            >
              {lines.map((line, j) => (
                <tspan key={j} x={at.x} dy={j ? '1.1em' : 0}>
                  {line}
                  {scores && j === lines.length - 1 && (
                    <tspan className="rp-score" dx={6}>
                      {scores[i] ?? '—'}
                    </tspan>
                  )}
                </tspan>
              ))}
            </text>
          </g>
        )
      })}
    </>
  )
}
