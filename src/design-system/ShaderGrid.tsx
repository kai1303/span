import { useRef, useState, type KeyboardEvent } from 'react'
import { motion } from 'motion/react'
import { useChartReveal, useChartEmphasis } from './ChartMotion'
import { ShaderField, churn, type Spot } from './IllosField'
import { Button } from './primitives'
import './illos-charts.css'
import './shaderCharts.css'

type Readout = { value: string; detail: string }
type Cell = Readout & { level: number; count: number }
type Props = {
  label: string
  summary: Readout
  columns: string[]
  rows: { name: string; cells: (Cell | null)[] }[]
  renderSelection?: (row: number, col: number) => React.ReactNode
  onSelect?: (row: number, col: number) => void
}

const Target = motion.create(Button)
const grid = [5, 7, 5.6] as const
const height = 28

/** Null leaves a blank outside the range. A measured zero still has a faint mark. */
export function ShaderGrid({ label, columns, rows, summary, onSelect, renderSelection }: Props) {
  const reveal = useChartReveal()
  const emphasis = useChartEmphasis()
  const cells = rows.flatMap((row) => row.cells)
  const width = columns.length
  const [hover, point] = useState(-1)
  const [focus, focusCell] = useState(-1)
  const [pinned, pin] = useState(-1)
  const [cursor, move] = useState(0)
  const surface = useRef<HTMLDivElement>(null)
  const current = hover >= 0 ? hover : focus >= 0 ? focus : pinned
  const active = cells[current]
  const readout = active ?? summary
  const tab = cells[cursor] ? cursor : cells.findIndex(Boolean)

  function navigate(event: KeyboardEvent, index: number) {
    if (event.key === 'Escape') {
      pin(-1)
      point(-1)
      focusCell(-1)
      return
    }
    const delta = { ArrowLeft: -1, ArrowRight: 1, ArrowDown: width, ArrowUp: -width }
    if (!Object.hasOwn(delta, event.key)) return
    event.preventDefault()
    const step = delta[event.key as keyof typeof delta]
    let next = index + step
    while (next >= 0 && next < cells.length && !cells[next]) next += step
    surface.current?.querySelector<HTMLButtonElement>('[data-cell="' + next + '"]')?.focus()
  }

  function field({ x, y, w, t, v }: Spot) {
    const dx = w / width
    if (y % height > 21 || Math.min(x % dx, dx - (x % dx)) < 3) return 0
    const k = Math.floor(y / height) * width + Math.floor(x / dx)
    if (!cells[k]) return 0
    const grain = (churn(x * 0.055 + t * 0.22, y * 0.07 - t * 0.18) - 0.5) * 0.2
    // Reserve the brightest band for a full cell so that near-complete
    // groups remain distinguishable from those at 100%.
    const density = v[k] === 1 ? 1 : v[k] > 0 ? 0.22 + 0.54 * v[k] + grain : 0.12
    const background = Math.max(0.1, density * (1 - 0.6 * v[cells.length * 2]))
    return background * Math.max(0, 1 - 1.28 * v[cells.length + k])
  }

  return (
    <motion.div
      className="ds-illos ds-shader-grid"
      role="group"
      aria-label={label}
      {...reveal}
      onKeyDown={(e) => {
        if (e.key === 'Escape') pin(-1)
      }}
    >
      <div className="ds-shader-summary">
        <strong>{readout.value}</strong>
        <span>{readout.detail}</span>
      </div>
      <div className="ds-shader-table">
        <div className="ds-shader-axis">
          {columns.map((name, j) => (
            <span key={name} data-lit={!!active && current % width === j}>
              {name}
            </span>
          ))}
        </div>
        <div className="ds-shader-dates">
          {rows.map(({ name }, i) => (
            <span key={name} data-lit={!!active && Math.floor(current / width) === i}>
              {name}
            </span>
          ))}
        </div>
        <div
          className="ds-shader-plot"
          ref={surface}
          style={{ gridTemplateColumns: 'repeat(' + width + ', 1fr)', height: rows.length * height }}
        >
          <ShaderField
            grid={grid}
            field={field}
            to={[
              ...cells.map((c) => c?.level ?? 0),
              ...cells.map((_, k) => Number(current === k)),
              Number(!!active),
            ]}
          />
          {cells.map((cell, k) => {
            if (!cell) return <span key={k} aria-hidden="true" />
            return (
              <Target
                {...emphasis}
                key={k}
                variant="quiet"
                data-cell={k}
                data-lit={k === current}
                tabIndex={k === tab ? 0 : -1}
                aria-label={cell.value + ' · ' + cell.detail}
                aria-pressed={pinned === k}
                onKeyDown={(e) => navigate(e, k)}
                onPointerEnter={() => point(k)}
                onPointerLeave={() => point(-1)}
                onFocus={() => {
                  move(k)
                  point(-1)
                  focusCell(k)
                }}
                onBlur={() => focusCell(-1)}
                onClick={() => {
                  point(-1)
                  focusCell(-1)
                  pin(k === pinned ? -1 : k)
                  if (cell.count) onSelect?.(Math.floor(k / width), k % width)
                }}
              >
                {cell.value}
              </Target>
            )
          })}
        </div>
      </div>
      {cells[pinned] && renderSelection?.(Math.floor(pinned / width), pinned % width)}
    </motion.div>
  )
}
