import { useId } from 'react'
import type { Drawing } from './project'

type Shape = Drawing['shapes'][number]

export function AreaSheet({ shape, detail }: { shape: Shape; detail: boolean }) {
  const gradient = useId()
  const { faces, readings, item, x, y } = shape
  const { color } = item
  // Each continuous run has a front, back, ridge and two end caps.
  const fronts = faces.filter((f) => f.i % 5 === 1)
  return (
    <>
      <defs>
        <linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity={detail ? 0.45 : 0.24} />
          <stop offset="100%" stopColor={color} stopOpacity={0.015} />
        </linearGradient>
      </defs>
      <g pointerEvents="none">
        {faces.map((f) => {
          const side = f.i % 5
          if (side === 0) return null
          return (
            <polygon
              key={f.i}
              points={f.points}
              fill={side === 1 ? 'url(#' + gradient + ')' : color}
              opacity={side === 1 ? 1 : side === 2 ? 0.52 : 0.22}
            />
          )
        })}
      </g>
      {fronts.map((f) => {
        const edge = f.points.split(' ').slice(1, -1).join(' ')
        return (
          <g key={f.i} fill="none" strokeLinejoin="round" strokeLinecap="round">
            <polyline points={edge} stroke="transparent" strokeWidth={12} />
            <polyline className="sp-ridge" points={edge} stroke={color} strokeWidth={2} />
          </g>
        )
      })}
      {detail &&
        readings &&
        readings.length <= 24 &&
        readings.map((r, i) => (
          <circle key={i} cx={r.x} cy={r.y} r={2.8} fill={color} stroke="var(--pane)" strokeWidth={1.2} />
        ))}
      <circle cx={x} cy={y} r={3.8} fill={color} stroke="var(--pane)" strokeWidth={1.5} />
    </>
  )
}
