import { useId, useState, type ReactNode, type CSSProperties } from 'react'
import { motion } from 'motion/react'
import { Tooltip } from '../primitives'
import { useChartReveal } from '../ChartMotion'
import type { processLayout, Segment } from './processFlow'
import './process-sankey.css'

type Props = {
  label: string
  layout: ReturnType<typeof processLayout>
  selected: string
  onSelect: (key: string) => void
  icons: ReactNode[]
  action?: (index: number) => void
  active?: number
  captions?: string[]
}
export function ProcessSankey({ label, layout, selected, onSelect, icons, action, active, captions }: Props) {
  const prefix = useId()
  const reveal = useChartReveal()
  const [hover, point] = useState('')
  const { width, height, main, sources, stops, streams, groups } = layout
  const current = groups.find((g) => g.key === (hover || selected))
  const ids = new Set(current?.ids)
  const pos = (x: number) => (x / width) * 100 + '%'
  const muted = (g: Segment) => !!current && !g.ids.some((id) => ids.has(id))
  function interact(g: Segment) {
    return {
      'aria-label': g.label + ', ' + g.ids.length,
      'aria-pressed': selected === g.key,
      'data-muted': muted(g),
      onMouseEnter: () => point(g.key),
      onMouseLeave: () => point(''),
      onFocus: () => point(g.key),
      onBlur: () => point(''),
      onClick: () => {
        point('')
        onSelect(selected === g.key ? '' : g.key)
      },
    }
  }
  return (
    <motion.div
      role="group"
      aria-label={label}
      {...reveal}
      className="ds-process"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          point('')
          onSelect('')
        }
      }}
    >
      <div className="ds-process-scroll" tabIndex={0} aria-label="Scroll through stages">
        <div style={{ minWidth: main.length * 132 }}>
          <div className="ds-process-head">
            {main.map((g, i) => (
              <Tooltip
                key={g.key}
                className="ds-process-step"
                hint={captions?.[i] ?? g.label}
                aria-pressed={action ? active === i : selected === g.key}
                aria-label={g.label + ', ' + (captions?.[i] ?? g.ids.length)}
                style={{ '--ink': g.color } as CSSProperties}
                onClick={() => (action ? action(i) : interact(g).onClick())}
              >
                {icons[i]}
                <span>{g.label}</span>
                <small>{captions?.[i] ?? g.ids.length}</small>
              </Tooltip>
            ))}
          </div>
          <div className="ds-process-graph" style={{ height }}>
            <svg
              viewBox={'0 0 ' + width + ' ' + height}
              preserveAspectRatio="none"
              className="ds-process-svg"
            >
              <defs>
                {streams.map((s, i) => (
                  <linearGradient id={prefix + i} key={s.key}>
                    <stop stopColor={s.from} />
                    <stop offset="100%" stopColor={s.color} />
                  </linearGradient>
                ))}
              </defs>
              {main.slice(1).map((s, i) => (
                <path
                  key={s.key}
                  d={'M' + main[i].x + ' 132H' + s.x}
                  stroke="currentColor"
                  strokeDasharray="3 5"
                  opacity=".2"
                />
              ))}
              {streams.map((s, i) => (
                <path
                  key={s.key}
                  fill={'url(#' + prefix + i + ')'}
                  d={s.path}
                  role="button"
                  tabIndex={0}
                  {...interact(s)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      interact(s).onClick()
                    }
                  }}
                />
              ))}
              {[...sources, ...main.slice(1), ...stops].map((p) => (
                <rect
                  key={p.key}
                  x={p.x - 3}
                  y={p.y - Math.max(0, 3 - p.size) / 2}
                  width={6}
                  height={Math.max(3, p.size)}
                  rx={2}
                  fill={p.color}
                  data-muted={muted(p)}
                  pointerEvents="none"
                />
              ))}
            </svg>
            {[...sources, ...stops].map((p) => {
              const first = p.key.startsWith('source:')
              return (
                <Tooltip
                  key={p.key}
                  className="ds-process-end"
                  data-start={first}
                  style={
                    {
                      left: pos(p.x + (first ? -108 : 5)),
                      width: pos(first ? 102 : 105),
                      top: p.y + p.size / 2,
                      '--ink': p.color,
                    } as CSSProperties
                  }
                  hint={p.label}
                  {...interact(p)}
                >
                  <span className="clip">{'caption' in p ? String(p.caption) : p.label}</span>
                  <strong>{p.ids.length}</strong>
                </Tooltip>
              )
            })}
            {main.slice(1).map((p) => (
              <Tooltip
                key={p.key}
                className="ds-process-count"
                disabled={!p.ids.length}
                style={{ left: pos(p.x), top: p.y - 18, '--ink': p.color } as CSSProperties}
                hint={p.label}
                {...interact(p)}
              >
                {p.ids.length}
              </Tooltip>
            ))}
          </div>
        </div>
      </div>
      <small className="ds-flow-caption" aria-live="polite">
        {current
          ? current.label + ' · ' + current.ids.length
          : 'Select a ribbon or count to see the matching records.'}
      </small>
    </motion.div>
  )
}
