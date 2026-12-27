import { useId } from 'react'
import type { Drawing } from './project'
import type { Link } from './model'

export function Connections({
  drawing,
  links,
  active,
}: {
  drawing: Drawing
  links: Link[]
  active?: string
}) {
  const marker = useId()
  const nodes = new Map(drawing.shapes.map((d) => [d.item.id, d]))
  return (
    <g aria-hidden pointerEvents="none">
      <defs>
        <marker id={marker} markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto">
          <path d="M0 0 L7 3.5 L0 7Z" fill="var(--secondary)" />
        </marker>
      </defs>
      {links.map(({ from, to }, i) => {
        const a = nodes.get(from),
          b = nodes.get(to)
        if (!a || !b) return null
        const dx = b.x - a.x,
          dy = b.y - a.y
        const t = Math.min(0.42, (16 * Math.sqrt(drawing.zoom) + 3) / Math.hypot(dx, dy))
        return (
          <line
            key={i}
            x1={a.x}
            y1={a.y}
            x2={b.x - dx * t}
            y2={b.y - dy * t}
            stroke="var(--secondary)"
            strokeWidth="1.3"
            opacity={!active || from === active || to === active ? 0.85 : 0.18}
            markerEnd={'url(#' + marker + ')'}
          />
        )
      })}
    </g>
  )
}
