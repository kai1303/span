import { moveDay, parseDay } from '../../dates'
import type { Grid } from '../isometric'
import type { Scene, Size } from './camera'

const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const dateLabel = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' })
type Props = { scene: Scene; grid: Grid; size: Size; zoom: number }
export function Axes({ scene, grid, size, zoom }: Props) {
  const { pos, week, day } = scene
  const first = grid.days[0]
  const monday = moveDay(first.date, -first.y)
  const labels: { x: number; y: number; text: string }[] = []
  function place(x: number, y: number, text: string) {
    if (x < 11 || x > size.width - 16 || y < 8 || y > size.height - 6) return
    if (labels.some((l) => Math.abs(l.x - x) < 44 && Math.abs(l.y - y) < 15)) return
    labels.push({ x, y, text })
  }
  const side = week.x >= 0 ? 0 : grid.weeks
  const edge = day.z >= 0 ? 7 : 0
  const step = Math.max(1, Math.ceil(grid.weeks / (4 * zoom)))
  for (let i = 0; i < grid.weeks; i++) {
    const p = pos(i + 0.5, edge)
    const date = moveDay(monday, i * 7)
    if (i % step === 0)
      place(p.x, p.y + 14, dateLabel.format(parseDay(date < first.date ? first.date : date)))
  }
  days.forEach((name, i) => {
    const p = pos(side, i + 0.5)
    if (i % 2 === 0 || zoom > 1.25) place(p.x - 28, p.y + 4, name)
  })
  return (
    <g className="iso-axis" aria-hidden>
      {labels.map(({ x, y, text }) => (
        <text key={text} x={x} y={y} textAnchor="middle">
          {text}
        </text>
      ))}
    </g>
  )
}
