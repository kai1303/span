import { useState } from 'react'
import { ChevronLeft, ChevronRight, ArrowUpRight } from 'lucide-react'
import { Button } from '../../primitives'
import { tilePaths } from '../isometric'
import type { Scene, Size } from './camera'
export type HeatDetail = { label: string; value?: string; caption?: string; onOpen?: () => void }
type Props = {
  flat: boolean
  faces: Scene['faces']
  tile: Scene['tiles'][number]
  size: Size
  progress: number
  details: HeatDetail[]
  active: boolean
}
export function Stack({ flat, faces, tile, size, progress, details, active }: Props) {
  const [page, setPage] = useState(0)
  const [lit, light] = useState(-1)
  const pages = Math.ceil(details.length / 4)
  const current = Math.max(0, Math.min(page, pages - 1))
  const rows = details.slice(current * 4, current * 4 + 4)
  const { width, height } = size
  const spacing = Math.min(58, (height - (pages > 1 ? 38 : 12)) / Math.max(1, rows.length))
  const unit = Math.min(68, width * 0.185, spacing * 1.06)
  const split = Math.max(0, (progress - 0.12) / 0.88)
  const left = width * (width <= 460 ? 0.19 : 0.25)
  // Start with the projected footprint so a rotated column separates in place.
  const basis = flat
    ? { dx: unit * 0.87, dy: 0, sx: 0, sy: unit * 0.54 }
    : {
        dx: faces.dx * (1 - split) + unit * 0.9 * split,
        dy: faces.dy * (1 - split) + unit * 0.22 * split,
        sx: faces.sx * (1 - split) - unit * 0.46 * split,
        sy: faces.sy * (1 - split) + unit * 0.29 * split,
      }
  const renderRows = rows.map((row, i) => {
    const target = (height - (pages > 1 ? 28 : 0)) / 2 + (i - (rows.length - 1) / 2) * spacing
    const y = tile.center.y - tile.h * (1 - (i + 0.5) / rows.length)
    const h = flat ? 0 : (tile.h / rows.length) * (1 - split) + unit * 0.39 * split
    const shape = tilePaths(basis, h)
    const x = tile.center.x * (1 - split) + left * split
    return {
      row,
      shape,
      target,
      x: x - (basis.dx + basis.sx) * 0.45,
      y: y * (1 - split) + target * split - (basis.dy + basis.sy) * 0.45 + h / 2,
    }
  })
  return (
    <div
      className="iso-stack"
      role="group"
      aria-label="Activity details"
      style={{ opacity: Math.min(1, progress * 4) }}
      aria-hidden={!active}
    >
      <svg width={width} height={height} aria-hidden>
        {renderRows
          .slice()
          .reverse()
          .map(({ x, y, shape, target }, i) => (
            <g
              key={i}
              data-level={4 - i}
              data-lit={lit === rows.length - 1 - i}
              className="iso-slice"
              onPointerEnter={() => light(rows.length - 1 - i)}
              onPointerLeave={() => light(-1)}
            >
              <line x1={left + unit * 0.65} y1={target} x2={width * 0.425} y2={target} opacity={split} />
              <g transform={`translate(${x} ${y})`}>
                {(['left', 'right', 'top'] as const).map((face) => (
                  <path key={face} className={'iso-' + face} d={shape[face]} />
                ))}
              </g>
            </g>
          ))}
      </svg>
      {!rows.length && <small className="iso-empty">No activity on this day</small>}
      {renderRows.map(({ row, target }, i) => {
        const content = (
          <>
            <span className="clip">
              {row.label}
              {row.caption && <small className="clip">{row.caption}</small>}
            </span>
            <span className="end">{row.value}</span>
            {row.onOpen && <ArrowUpRight />}
          </>
        )
        const props = {
          'data-lit': lit === i,
          onPointerEnter: () => light(i),
          onPointerLeave: () => light(-1),
          className: 'iso-block line',
          style: { top: target, opacity: split },
        }
        return row.onOpen ? (
          <Button key={i} {...props} disabled={!active} onClick={row.onOpen}>
            {content}
          </Button>
        ) : (
          <div key={i} {...props}>
            {content}
          </div>
        )
      })}
      {pages > 1 && (
        <div className="line iso-pages">
          <Button
            variant="quiet"
            aria-label="Previous activities"
            disabled={!current || !active}
            onClick={() => setPage(current - 1)}
          >
            <ChevronLeft />
          </Button>
          <small>
            {current + 1} / {pages}
          </small>
          <Button
            variant="quiet"
            aria-label="Next activities"
            disabled={current + 1 >= pages || !active}
            onClick={() => setPage(current + 1)}
          >
            <ChevronRight />
          </Button>
        </div>
      )}
    </div>
  )
}
