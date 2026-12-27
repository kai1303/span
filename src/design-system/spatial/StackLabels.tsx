import type { Size } from '../home/scene/camera'
import type { Drawing } from './project'

type Props = Size & { labels: Drawing['stackLabels']; active?: string }

// Keep the text legible even when several tiny segments touch.
export function StackLabels({ labels, active, width, height }: Props) {
  const gap = Math.min(22, (height - 20) / labels.length)
  const x = Math.max(...labels.map((line) => line.x)) + 28
  const end = Math.min(width - 6, x + 152)
  let previous = -gap
  return (
    <g aria-hidden pointerEvents="none">
      {labels.map(({ item, x: start, y }, i) => {
        const limit = height - 12 - (labels.length - i - 1) * gap
        const baseline = Math.min(limit, Math.max(previous + gap, y))
        previous = baseline
        const length = Math.floor((end - x - item.value.length * 7 - 10) / 6.5)
        const label =
          item.label.length > length ? item.label.slice(0, Math.max(0, length - 1)) + '…' : item.label
        const color = item.id === active ? 'var(--text)' : 'var(--secondary)'
        return (
          <g key={item.id} fill={color}>
            <line x1={start + 4} y1={y} x2={x - 7} y2={baseline} stroke={item.color} />
            <text x={x} y={baseline + 4} style={{ textAnchor: 'start' }}>
              {label}
            </text>
            <text x={end} y={baseline + 4} style={{ textAnchor: 'end', fontWeight: 550 }}>
              {item.value}
            </text>
          </g>
        )
      })}
    </g>
  )
}
