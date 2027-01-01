import {
  Fragment,
  useEffect,
  useId,
  useState,
  type CSSProperties,
  type FocusEvent,
  type RefObject,
} from 'react'
import { animate, cancelFrame, frame, inView, motion, useMotionValue } from 'motion/react'
import { Switcher, Tooltip } from '../primitives'
import { useControlMotion } from '../motion'
import { useViewMotion } from '../useViewMotion'
import { ChartReadout, useChartReveal, usePlotEntrance } from '../ChartMotion'
import { blank, color, number } from './chartTheme'
import { flowSelection, type SankeyLayout, type SankeyMark } from './sankey'
import { ribbonTrace, type TrafficTrace } from './traffic'
import { SHADES } from '../laneField'
import { drawRibbonField, tileHeight } from './ribbonField'
import './sankey.css'

type Props = {
  describe?: (ids: string[]) => string
  dotted?: boolean
  layout: SankeyLayout
  label: string
  headings: [string, string, string] | [string, string, string, string]
} & (
  | { selected: string; onSelect: (key: string) => void; traffic?: never }
  | { traffic: TrafficTrace; selected?: never; onSelect?: never }
)

// All bands share a clock. Changing speed never resets the particle pattern.
function useRibbonClock(ref: RefObject<HTMLDivElement | null>, enabled: boolean, inspecting: boolean) {
  const clock = useMotionValue(4)
  const speed = useMotionValue(1)
  useEffect(() => {
    if (!enabled || !ref.current) return
    const still = window.matchMedia('(prefers-reduced-motion: reduce)')
    let elapsed = 0
    const advance = ({ delta }: { delta: number }) => {
      elapsed += delta
      if (elapsed < 32) return
      clock.set(clock.get() + (elapsed * speed.get()) / 1000)
      elapsed = 0
    }
    const sync = () => {
      if (still.matches) cancelFrame(advance)
      else frame.update(advance, true)
    }
    const stop = () => {
      cancelFrame(advance)
      still.removeEventListener('change', sync)
    }
    const disconnect = inView(ref.current, () => {
      sync()
      still.addEventListener('change', sync)
      return stop
    })
    return () => {
      disconnect()
      stop()
    }
  }, [enabled, ref, speed, clock])
  useEffect(() => {
    if (!enabled) return
    const change = animate(speed, inspecting ? 2 : 1, { duration: 0.22, ease: 'easeOut' })
    return () => change.stop()
  }, [enabled, inspecting, speed])
  return clock
}

export function SankeyChart({
  layout,
  label,
  headings,
  describe,
  selected,
  onSelect,
  traffic,
  dotted = false,
}: Props) {
  const prefix = useId()
  const { reduced } = useControlMotion()
  // Use the same easing for both ends of a ribbon and its node markers.
  const transition = { duration: reduced ? 0 : 0.24, ease: 'easeOut' as const }
  const reveal = useChartReveal()
  const { ref, ready } = usePlotEntrance()
  const [hover, point] = useState('')
  const [focus, focusOn] = useState('')
  const [pair, setPair] = useState(headings.length === 4 ? 0 : 1)
  const grid = useViewMotion(pair)
  const { height, stages, bands } = layout
  const current = flowSelection(layout, hover || focus || selected || '')
  const trace = traffic && ribbonTrace(traffic, current)
  const inspecting = trace?.inspecting ?? !!current
  const clock = useRibbonClock(ref, dotted && ready && !!stages[0].length, inspecting)
  // Three-column charts have wider gaps. Keep the particle spacing close to the four-column chart.
  const fieldWidth = stages.length === 3 ? 180 : 100
  if (!stages[0].length) return blank
  const detail = inspecting && describe ? describe(trace?.previewIds() ?? current?.ids ?? []) : ''
  const highlight = new Set(current?.ids)
  const connected = trace?.connected ?? ((ids: string[]) => !current || ids.some((id) => highlight.has(id)))
  const value = trace?.value ?? ((mark: SankeyMark) => number(mark.ids.length))
  function select(mark?: SankeyMark) {
    if (trace) trace.select(mark)
    else onSelect?.(mark && mark.key !== selected ? mark.key : '')
  }
  function interaction(mark: SankeyMark) {
    const { key, label, ids } = mark
    return {
      'aria-label': label + ', ' + value(mark),
      'aria-pressed': trace?.pressed(mark) ?? selected === key,
      'data-muted': !connected(ids),
      onClick: () => select(mark),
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
      data-traffic={!!traffic}
      data-stages={stages.length}
      role="group"
      aria-label={label}
      ref={dotted ? ref : undefined}
      {...(dotted ? {} : reveal)}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          point('')
          focusOn('')
          select()
        }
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
            onSelect?.('')
          }}
          onReselect={() => select()}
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
                    <strong>{value(b)}</strong>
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
                        {dotted && (
                          <>
                            <pattern
                              id={id + 'lane'}
                              patternUnits="userSpaceOnUse"
                              width={100}
                              height={tileHeight}
                              viewBox={`0 0 ${fieldWidth} ${tileHeight}`}
                              preserveAspectRatio="none"
                              ref={(tile) => {
                                if (tile) return drawRibbonField(tile, r.key, clock, fieldWidth)
                              }}
                            >
                              <rect width={fieldWidth} height={tileHeight} fill="white" opacity={0.2} />
                              {SHADES.map(([threshold, width, alpha], shade) => (
                                <path
                                  key={threshold}
                                  stroke="white"
                                  strokeWidth={width * 1.15}
                                  opacity={alpha * (1 - shade * 0.09)}
                                />
                              ))}
                            </pattern>
                            <mask
                              id={id + 'field'}
                              maskUnits="userSpaceOnUse"
                              x={0}
                              y={0}
                              width={100}
                              height={height}
                            >
                              <motion.rect
                                height={height}
                                fill={'url(#' + id + 'lane)'}
                                initial={false}
                                animate={{ width: ready ? 100 : 0 }}
                                transition={{
                                  duration: reduced ? 0 : 0.48,
                                  delay: reduced ? 0 : i * 0.06,
                                  ease: 'easeOut',
                                }}
                              />
                            </mask>
                          </>
                        )}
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
                        mask={dotted ? 'url(#' + id + 'field)' : undefined}
                        animate={{
                          d: r.path,
                          ...(dotted
                            ? {
                                opacity: connected(r.ids) ? 1 : 0.2,
                                fillOpacity: inspecting ? 1 : 0.91,
                              }
                            : {}),
                        }}
                        transition={transition}
                        role="button"
                        tabIndex={0}
                        fill={'url(#' + id + ')'}
                        {...interaction(r)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault()
                            select(r)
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
      <ChartReadout className="ds-flow-caption" active={inspecting}>
        {detail ? (
          <>
            {current && <b>{current.label} · </b>}
            {detail}
          </>
        ) : current ? (
          current.label + ' · ' + (trace?.hint ?? value(current))
        ) : trace?.inspecting ? (
          'Select another stage to narrow the route. Escape clears it.'
        ) : (
          'Select a ribbon or label to explore the flow.'
        )}
      </ChartReadout>
    </motion.div>
  )
}
