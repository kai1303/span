import { useId, useState, type ReactNode, type CSSProperties } from 'react'
import { motion, useReducedMotion } from 'motion/react'
import { Tooltip } from '../primitives'
import { useChartReveal, useChartSweep } from '../ChartMotion'
import type { processLayout, Segment } from './processFlow'
import './process-sankey.css'

type Props = {
  label: string
  dotted?: boolean
  showValues?: boolean
  layout: ReturnType<typeof processLayout>
  selected: string
  onSelect: (key: string) => void
  icons: ReactNode[]
  action?: (index: number) => void
  active?: number
  captions?: string[]
}
export function ProcessSankey({
  label,
  layout,
  selected,
  onSelect,
  icons,
  action,
  active,
  captions,
  showValues = true,
  dotted = false,
}: Props) {
  const prefix = useId()
  const reduced = useReducedMotion()
  const reveal = useChartReveal()
  const sweep = useChartSweep()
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
      {...(dotted ? {} : reveal)}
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
                {...(dotted ? interact(g) : {})}
                className="ds-process-step"
                hint={captions?.[i] ?? g.label}
                aria-pressed={action ? active === i : selected === g.key}
                aria-label={g.label + ', ' + (captions?.[i] ?? g.ids.length)}
                style={{ '--ink': g.color } as CSSProperties}
                onClick={() => (action ? action(i) : interact(g).onClick())}
              >
                {icons[i]}
                <span>{g.label}</span>
                {showValues && <small>{captions?.[i] ?? g.ids.length}</small>}
              </Tooltip>
            ))}
          </div>
          <div className="ds-process-graph" style={{ height }}>
            <motion.svg
              {...(dotted ? sweep(0) : {})}
              viewBox={'0 0 ' + width + ' ' + height}
              preserveAspectRatio="none"
              className="ds-process-svg"
            >
              <defs>
                {dotted && (
                  <>
                    <pattern id={prefix + 'dots'} width={5} height={5} patternUnits="userSpaceOnUse">
                      <rect width={5} height={5} fill="white" opacity={0.2} />
                      <circle cx={2.5} cy={2.5} r={1.55} fill="white" />
                    </pattern>
                    <mask
                      id={prefix + 'ribbons'}
                      maskUnits="userSpaceOnUse"
                      x="0"
                      y="0"
                      width={width}
                      height={height}
                    >
                      <motion.rect
                        x={-6}
                        width={width + 12}
                        height={height}
                        fill={'url(#' + prefix + 'dots)'}
                        initial={false}
                        animate={{ x: current ? 5 : 0 }}
                        transition={{ duration: reduced ? 0 : 0.3, ease: 'easeOut' }}
                      />
                    </mask>
                  </>
                )}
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
                <motion.path
                  key={s.key}
                  mask={dotted ? 'url(#' + prefix + 'ribbons)' : undefined}
                  initial={false}
                  animate={
                    dotted
                      ? { opacity: muted(s) ? 0.2 : 1, fillOpacity: current && !muted(s) ? 1 : 0.78 }
                      : undefined
                  }
                  transition={{ duration: reduced ? 0 : 0.2, ease: 'easeOut' }}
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
            </motion.svg>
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
                  {showValues && <strong>{p.ids.length}</strong>}
                </Tooltip>
              )
            })}
            {showValues &&
              main.slice(1).map((p) => (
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
        {!showValues
          ? (current?.label ?? 'Select a ribbon or stage to see its sessions.')
          : current
            ? current.label + ' · ' + current.ids.length
            : 'Select a ribbon or count to see the matching records.'}
      </small>
    </motion.div>
  )
}
