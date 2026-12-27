import { useId } from 'react'
import type { Drawing } from './project'
import type { Plot, Item } from './model'
import { TreemapTile } from './TreemapTile'
import { AreaSheet } from './AreaSheet'
import { Connections } from './Connections'

type Props = {
  drawing: Drawing
  plot: Plot
  active?: string
  selected?: Item
  highlight: (id: string) => void
  pick: (id: string) => void
}
export function Solids({ drawing, plot, active, selected, highlight, pick }: Props) {
  const { shapes, zoom, marks, lines } = drawing
  const prefix = useId()
  const network = plot.kind === 'network'
  const area = plot.kind === 'area'
  const bars = plot.kind === 'bars'
  const activeStack = bars && active ? plot.items.find((item) => item.id === active)?.group : undefined
  const positions: number[][] = []
  const place = (x: number, y: number, width: number) => {
    if (positions.some(([a, b, w]) => Math.abs(x - a) < (width + w) / 2 && Math.abs(y - b) < 15)) return false
    positions.push([x, y, width])
    return true
  }
  return (
    <>
      {lines.map((l, i) => (
        <polyline
          key={i}
          fill="none"
          stroke={l.color ?? 'var(--edge)'}
          points={l.path}
          strokeDasharray={l.dashed ? '4 4' : undefined}
        />
      ))}
      {area &&
        lines.map(
          ({ label, origin }, i) =>
            label && (
              <text
                key={i}
                x={origin.x - 10}
                y={origin.y + 4}
                className="sp-tick"
                style={{ textAnchor: 'end' }}
              >
                {label}
              </text>
            ),
        )}
      {area &&
        !selected &&
        shapes.map(({ item, faces }) => (
          <g
            key={item.id}
            aria-hidden
            fill="transparent"
            style={{ cursor: 'pointer' }}
            onClick={() => pick(item.id)}
          >
            {faces
              .filter((f) => f.i % 5 === 1)
              .map((f) => (
                <polygon key={f.i} points={f.points} />
              ))}
          </g>
        ))}
      {plot.links && <Connections drawing={drawing} links={plot.links} active={active} />}
      {shapes.map(({ item, faces, x, y }, i) => {
        const hot = item.id === active && item.id !== selected?.id
        const gradient = prefix + '-' + i
        const r = 15 * Math.sqrt(zoom)
        const tag = item.tag && item.tag.length > 33 ? item.tag.slice(0, 30) + '…' : item.tag
        return (
          <g
            key={item.id}
            className="sp-piece"
            data-inspection={selected ? 'detail' : 'overview'}
            role="button"
            aria-pressed={item.id === selected?.id}
            aria-label={item.label + ', ' + item.value + (item.note ? ', ' + item.note : '')}
            tabIndex={0}
            data-hot={hot}
            data-stack={bars || undefined}
            data-area={area || undefined}
            opacity={
              active && active !== selected?.id && !hot && !(activeStack && item.group === activeStack)
                ? 0.4
                : 1
            }
            onPointerEnter={(e) => {
              if (!drawing.alignedArea && e.pointerType !== 'touch') highlight(item.id)
            }}
            onPointerLeave={() => highlight('')}
            onFocus={(e) => {
              if (e.currentTarget.matches(':focus-visible')) highlight(item.id)
            }}
            onBlur={() => highlight('')}
            onClick={() => pick(item.id)}
            onKeyDown={(e) => {
              if (['ArrowLeft', 'ArrowUp', 'ArrowRight', 'ArrowDown', 'Home', 'End'].includes(e.key)) {
                e.preventDefault()
                const group = e.currentTarget.ownerSVGElement
                const controls = group?.querySelectorAll<SVGGElement>('.sp-piece')
                if (!controls) return
                const step = e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 1
                const next =
                  e.key === 'Home'
                    ? 0
                    : e.key === 'End'
                      ? controls.length - 1
                      : (i + step + controls.length) % controls.length
                controls[next]?.focus()
                return
              }
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                pick(item.id)
              }
            }}
          >
            <g className="sp-lift">
              {plot.kind === 'treemap' ? (
                <TreemapTile shape={shapes[i]} detail={!!selected} flat={drawing.flat} />
              ) : area ? (
                <AreaSheet shape={shapes[i]} detail={!!selected} />
              ) : network ? (
                <>
                  <defs>
                    <radialGradient id={gradient} cx=".32" cy=".21" r=".87">
                      <stop offset="0%" stopColor={'color-mix(in srgb,' + item.color + ' 53%,white)'} />
                      <stop offset="47%" stopColor={item.color} />
                      <stop offset="100%" stopColor={'color-mix(in srgb,' + item.color + ' 46%,black)'} />
                    </radialGradient>
                  </defs>
                  <circle cx={x} cy={y} r={r} fill={drawing.flat ? item.color : 'url(#' + gradient + ')'} />
                </>
              ) : (
                faces.map((f) => (
                  <polygon
                    key={f.i}
                    points={f.points}
                    fill={
                      bars
                        ? barFill(item.color, f.i)
                        : f.tone === 1
                          ? item.color
                          : 'color-mix(in srgb,' + item.color + ' ' + Math.round(f.tone * 100) + '%,black)'
                    }
                    stroke={
                      plot.kind === 'ring' && f.tone !== 1
                        ? 'color-mix(in srgb,' + item.color + ' ' + Math.round(f.tone * 100) + '%,black)'
                        : 'none'
                    }
                    strokeWidth={0.6}
                    strokeLinejoin="round"
                  />
                ))
              )}
              {tag && (!selected || network) && place(x, y, tag.length * 6) && (
                <text className={network ? 'sp-name' : 'sp-amount'} x={x} y={network ? y + r + 16 : y + 4}>
                  {tag}
                </text>
              )}
            </g>
          </g>
        )
      })}
      {marks?.map(({ x, y, label, total }, i) => {
        const baseline = y + (total ? -11 : bars || area ? 19 : 15)
        if (!place(x, baseline, label.length * 6 + (bars ? 9 : 0))) return null
        return (
          <text key={i} x={x} y={baseline} className={total ? 'sp-amount' : 'sp-tick'}>
            {label}
          </text>
        )
      })}
    </>
  )
}

function barFill(color: string, face: number) {
  if (face === 4) return 'color-mix(in srgb,' + color + ' 72%,white)'
  if (face % 2 === 0) return color
  return 'color-mix(in srgb,' + color + ' 65%,black)'
}
