import { useId } from 'react'
import type { Drawing } from './project'
import './treemap.css'

type Props = { shape: Drawing['shapes'][number]; detail: boolean; flat: boolean }

export function TreemapTile({ shape, detail, flat }: Props) {
  const id = useId()
  const { faces, item, tile, x, y } = shape
  const tint = (amount: number) => 'color-mix(in srgb,' + item.color + ' ' + amount + '%,var(--pane))'
  const amount = !detail && tile && item.value.length * 7 <= tile.width ? item.value : item.share
  return (
    <>
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0.25" y2="1">
          <stop offset="0" stopColor={tint(43)} />
          <stop offset="1" stopColor={tint(26)} />
        </linearGradient>
      </defs>
      {faces.map((f) =>
        f.tone === 1 ? (
          <polygon
            key={f.i}
            points={f.points}
            fill={'url(#' + id + ')'}
            stroke="var(--pane)"
            strokeWidth={2}
            strokeLinejoin="round"
          />
        ) : (
          !flat && (
            <polygon
              key={f.i}
              points={f.points}
              fill={tint(f.i % 2 === 0 ? 23 : 15)}
              stroke="var(--pane)"
              strokeWidth={1}
            />
          )
        ),
      )}
      {tile && tile.height > 0 && amount && amount.length * (detail ? 11 : 6.5) <= tile.width && (
        <foreignObject
          aria-hidden
          pointerEvents="none"
          x={x - tile.width / 2}
          y={y - tile.height / 2}
          width={tile.width}
          height={tile.height}
        >
          <div className="sp-tile-label" data-small={tile.width < 60 || undefined}>
            {tile.height >= 36 && <span className="clip">{item.label}</span>}
            <strong>{amount}</strong>
          </div>
        </foreignObject>
      )}
    </>
  )
}
