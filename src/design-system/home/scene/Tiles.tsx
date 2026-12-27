import { nextIndex, tilePaths, type Grid } from '../isometric'
import type { Scene } from './camera'

type Props = {
  scene: Scene
  grid: Grid
  active: string
  selected: string
  highlight: string
  progress: number
  zoom: number
  describe: (index: number) => string
  hover: (date: string) => void
  focus: (date: string) => void
  select: (date: string) => void
}
export function Tiles({
  scene,
  grid,
  active,
  selected,
  highlight,
  progress,
  zoom,
  describe,
  hover,
  focus,
  select,
}: Props) {
  const footprint = tilePaths(scene.faces, 0).top
  return (
    <g opacity={selected ? 0 : 1 - progress} pointerEvents={selected ? 'none' : undefined}>
      {scene.tiles.map(({ date, index, level, left, top, h, center }) => {
        const shape = tilePaths(scene.faces, h)
        const hot = highlight === date
        return (
          <g
            key={date}
            className="iso-tile"
            data-level={level}
            data-index={index}
            transform={`translate(${left} ${top})`}
            data-hot={hot}
            opacity={highlight && !hot ? 0.4 : 1}
            role="button"
            aria-hidden={selected && date !== selected ? true : undefined}
            tabIndex={active === date ? 0 : -1}
            aria-pressed={selected === date}
            aria-label={describe(index)}
            onPointerEnter={(e) => {
              if (e.pointerType !== 'touch') hover(date)
            }}
            onPointerLeave={() => hover('')}
            onFocus={(e) => {
              if (e.currentTarget.matches(':focus-visible')) focus(date)
            }}
            onBlur={() => focus('')}
            onClick={() => select(selected ? '' : date)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                select(date === selected ? '' : date)
                return
              }
              const next = nextIndex(e.key, index, grid.days.length)
              if (next == null) return
              e.preventDefault()
              if (selected) select(grid.days[next].date)
              e.currentTarget.ownerSVGElement?.querySelector<SVGGElement>(`[data-index="${next}"]`)?.focus()
            }}
          >
            <path d={footprint} fill="transparent" />
            <g className="iso-cube">
              {(['left', 'right', 'top'] as const).map((face) => (
                <path key={face} className={'iso-' + face} d={shape[face]} />
              ))}
              {zoom >= 1.6 && scene.scale > 28 && (
                <text
                  x={center.x - left}
                  y={center.y - top - h}
                  textAnchor="middle"
                  dominantBaseline="middle"
                  aria-hidden
                >
                  {Number(date.slice(-2))}
                </text>
              )}
            </g>
          </g>
        )
      })}
    </g>
  )
}
