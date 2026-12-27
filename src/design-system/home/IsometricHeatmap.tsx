import { useMemo, useState } from 'react'
import { moveDay, parseDay } from '../dates'
import { heatGrid, type HeatPoint, type Projection } from './isometric'
import { HeatSurface } from './HeatSurface'
import type { HeatDetail } from './scene/Stack'
import { blank, number } from './chartTheme'
import './isometric.css'
import './scene/scene.css'

const shortLabel = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' })
const dayLabel = new Intl.DateTimeFormat('en-US', {
  weekday: 'short',
  month: 'short',
  day: 'numeric',
  year: 'numeric',
})
export type IsometricHeatmapProps = {
  label: string
  data: HeatPoint[]
  endDate: string
  startDate?: string
  unit?: string
  selected?: string
  onSelect?: (date: string) => void
  details?: (date: string) => HeatDetail[]
  initialView?: Projection
  palette?: 'lavender' | 'emerald' | 'amber'
}
export function IsometricHeatmap({
  label,
  data,
  endDate,
  startDate = moveDay(endDate, -83),
  selected,
  onSelect,
  details,
  initialView = '3D',
  unit = '',
  palette = 'lavender',
}: IsometricHeatmapProps) {
  const [view, setView] = useState(initialView)
  const [picked, pick] = useState('')
  const grid = useMemo(() => heatGrid(data, startDate, endDate, view), [data, startDate, endDate, view])
  const labels = useMemo(
    () =>
      grid?.days.map(({ date, value }) => {
        const day = parseDay(date)
        const count = ' · ' + number(value) + (value === 1 ? unit.replace(/s$/, '') : unit)
        return { full: dayLabel.format(day) + count, short: shortLabel.format(day) + count }
      }),
    [grid, unit],
  )
  if (!grid || !labels) return blank
  const count = grid.days.filter((d) => d.value > 0).length
  const current = grid.days.find((d) => d.date === (selected ?? picked))
  const select = (date: string) => {
    pick(date)
    onSelect?.(date)
  }
  return (
    <div className="iso-map" role="group" aria-label={label} data-palette={palette}>
      <HeatSurface
        key={startDate + endDate}
        grid={grid}
        selected={current}
        describe={(i, compact) => (compact ? labels[i].short : labels[i].full)}
        select={select}
        switchView={setView}
        details={details}
      />
      <div className="line iso-key">
        <small>
          {count} active {count === 1 ? 'day' : 'days'}
        </small>
        {grid.depth && (
          <small className="iso-guide">{current ? 'Esc to return' : 'Drag to rotate · Scroll to zoom'}</small>
        )}
        <small className="line">
          Less{' '}
          {[0, 1, 2, 3, 4].map((n) => (
            <i key={n} data-level={n} />
          ))}{' '}
          More
        </small>
      </div>
    </div>
  )
}
