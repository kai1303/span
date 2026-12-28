import { Fragment, useId, useState, type CSSProperties, type FocusEvent } from 'react'
import { motion } from 'motion/react'
import { Switcher, Tooltip } from '../primitives'
import { useControlMotion } from '../motion'
import { useViewMotion } from '../useViewMotion'
import { useChartReveal } from '../ChartMotion'
import { blank, color, number } from './chartTheme'
import { flowSelection, type SankeyLayout } from './sankey'
import './sankey.css'

type Props = {
  layout: SankeyLayout
  label: string
  headings: [string, string, string] | [string, string, string, string]
  selected: string
  onSelect: (key: string) => void
}

export function SankeyChart({ layout, label, headings, selected, onSelect }: Props) {
  const prefix = useId()
  const { reduced } = useControlMotion()
  // Use the same easing for both ends of a ribbon and its node markers.
  const transition = { duration: reduced ? 0 : 0.24, ease: 'easeOut' as const }
  const reveal = useChartReveal()
  const [hover, point] = useState('')
  const [focus, focusOn] = useState('')
  const [pair, setPair] = useState(headings.length === 4 ? 0 : 1)
  const grid = useViewMotion(pair)
  const { height, stages, bands } = layout
  if (!stages[0].length) return blank
  const current = flowSelection(layout, hover || focus || selected)
  const highlight = new Set(current?.ids)
  function interaction({ key, label, ids }: { key: string; label: string; ids: string[] }) {
    const active = !current || ids.some((id) => highlight.has(id))
    return {
      'aria-label': label + ', ' + number(ids.length),
      'aria-pressed': selected === key,
      'data-muted': !active,
      onClick: () => onSelect(key === selected ? '' : key),
      onMouseEnter: () => point(key),
      onMouseLeave: () => point(''),
      onFocus: (event: FocusEvent) => {
        if (event.currentTarget.matches(':focus-visible')) {
          point('')
          focusOn(key)
        }
      },
      onBlur: () => focusOn(''),
    }
  }
  return (
    <motion.div
      className="ds-flow"
      data-stages={stages.length}
      role="group"
      aria-label={label}
      {...reveal}
      onKeyDown={(e) => {
        if (e.key === 'Escape') onSelect('')
      }}
    >
      <div className="ds-flow-pairs">
        <Switcher
          fit
          label="Visible stages"
          options={bands.map((_, i) => i)}
          value={pair}
          optionLabel={(index) =>
            headings.length === 4 ? headings[index + 1] : headings[index] + ' → ' + headings[index + 1]
          }
          onChange={(index) => {
            point('')
            focusOn('')
            setPair(index)
            onSelect('')
          }}
          onReselect={() => onSelect('')}
        />
      </div>
      <div ref={grid} className="ds-flow-grid" data-pair={pair}>
        {stages.map((blocks, i) => (
          <Fragment key={i}>
            <div
              className="ds-flow-stage"
              data-stage={i}
              data-visible={i === pair || i === pair + 1}
              data-side={i === pair ? 'left' : i === pair + 1 ? 'right' : undefined}
            >
              <small>{headings[i]}</small>
              <motion.div initial={false} animate={{ height }} transition={transition}>
                {blocks.map((b, j) => (
                  <Tooltip
                    initial={false}
                    animate={{ top: b.top + b.size / 2, '--node-size': b.size + 'px' }}
                    transition={transition}
                    key={b.key}
                    className="ds-flow-node"
                    hint={b.label}
                    {...interaction(b)}
                    style={
                      {
                        '--node-color': b.node.color ?? color(j),
                      } as CSSProperties
                    }
                  >
                    <span className="clip">{b.label}</span>
                    <strong>{number(b.ids.length)}</strong>
                  </Tooltip>
                ))}
              </motion.div>
            </div>
            {bands[i] && (
              <motion.svg
                initial={false}
                animate={{ height, viewBox: '0 0 100 ' + height }}
                transition={transition}
                className="ds-flow-band"
                data-visible={i === pair}
                role="group"
                aria-label={headings[i] + ' to ' + headings[i + 1]}
                preserveAspectRatio="none"
              >
                {bands[i].map((r, k) => {
                  const id = prefix + '-' + i + '-' + k
                  return (
                    <Fragment key={r.key}>
                      <defs>
                        <linearGradient id={id}>
                          <stop stopColor={r.source.node.color ?? color(blocks.indexOf(r.source))} />
                          <stop
                            offset="100%"
                            stopColor={r.target.node.color ?? color(stages[i + 1].indexOf(r.target))}
                          />
                        </linearGradient>
                      </defs>
                      <motion.path
                        initial={false}
                        animate={{ d: r.path }}
                        transition={transition}
                        role="button"
                        tabIndex={0}
                        fill={'url(#' + id + ')'}
                        {...interaction(r)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault()
                            onSelect(selected === r.key ? '' : r.key)
                          }
                        }}
                      />
                    </Fragment>
                  )
                })}
              </motion.svg>
            )}
          </Fragment>
        ))}
      </div>
      <small className="ds-flow-caption" aria-live="polite">
        {current
          ? current.label + ' · ' + number(current.ids.length)
          : 'Select a ribbon or label to explore the flow.'}
      </small>
    </motion.div>
  )
}
