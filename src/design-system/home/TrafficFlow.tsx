import { Fragment, useId, useMemo, useState, type CSSProperties, type FocusEvent } from 'react'
import { motion } from 'motion/react'
import { Button } from '../primitives'
import { useControlMotion } from '../motion'
import { useChartSweep } from '../ChartMotion'
import { trafficLayout, traceTraffic, type TrafficPins, type TrafficRoute } from './traffic'
import './traffic.css'

type Props = {
  routes: TrafficRoute[]
  headings: string[]
  order: string[][]
  label: string
  format: (value: number) => string
  pins: TrafficPins
  onChange: (pins: TrafficPins) => void
  colors?: Record<string, string>
}
const palette = ['#99aaff', '#6cd8cc', '#c3a3ff', '#88cbf5']

export function TrafficFlow({ routes, headings, order, label, format, pins, onChange, colors }: Props) {
  const prefix = useId()
  const { reduced, transition } = useControlMotion()
  const sweep = useChartSweep()
  const [over, point] = useState<{ i: number; names: string[] } | null>(null)
  const data = useMemo(() => trafficLayout(routes, pins, order), [routes, pins, order])
  const color = (i: number, name: string) => colors?.[name] ?? palette[i % palette.length]
  const height = Math.max(214, ...data.nodes.map((column) => column.length * 54))
  const lit = useMemo(() => {
    if (!over) return null
    const branch = Object.fromEntries(over.names.map((name, j) => [over.i + j, name]))
    const preview = trafficLayout(routes, { ...pins, ...branch }, order)
    return preview.nodes[0].some((n) => n.value > 0) ? preview : trafficLayout(routes, branch, order)
  }, [over, routes, pins, order])
  const inspecting = !!over || Object.keys(pins).length > 0
  function target(i: number, names: string[], value: number) {
    const choose = () => onChange(traceTraffic(routes, pins, i, names))
    const pressed = names.every((name, j) => pins[i + j] === name)
    return {
      'aria-label': names.join(' → ') + ', ' + format(value),
      'aria-pressed': pressed,
      onClick: choose,
      onMouseEnter: () => point({ i, names }),
      onMouseLeave: () => point(null),
      onFocus: (event: FocusEvent) => {
        if (event.currentTarget.matches(':focus-visible')) point({ i, names })
      },
      onBlur: () => point(null),
    }
  }
  return (
    <div
      className="ds-traffic"
      role="group"
      aria-label={label}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          point(null)
          onChange({})
        }
      }}
    >
      <div
        className="ds-traffic-grid"
        data-inspecting={inspecting}
        style={{ '--flow-height': height + 'px' } as CSSProperties}
      >
        {data.nodes.map((nodes, i) => (
          <Fragment key={headings[i]}>
            <div className="ds-traffic-stops">
              <small>{headings[i]}</small>
              <div>
                {nodes.map(({ name, value, y }, j) => (
                  <Button
                    variant="quiet"
                    key={name}
                    {...target(i, [name], value)}
                    data-dim={!(lit ?? data).nodes[i][j].value}
                    style={{ top: 100 * y + '%', '--stop-hue': color(i, name) } as CSSProperties}
                  >
                    <i aria-hidden />
                    <span className="clip">{name}</span>
                    <strong>{format(value)}</strong>
                  </Button>
                ))}
              </div>
            </div>
            {data.links[i] && (
              <motion.svg
                {...sweep(i)}
                role="group"
                aria-label={headings[i] + ' to ' + headings[i + 1]}
                viewBox="0 0 100 100"
                preserveAspectRatio="none"
              >
                {data.links[i].map(({ labels, weight, path, value }, j) => {
                  const id = prefix + '-' + i + '-' + j
                  const active = (lit ?? data).links[i][j].value
                  const width = 1 + 14 * Math.sqrt((active || weight) / data.total)
                  const events = target(i, labels, value)
                  return (
                    <g
                      key={JSON.stringify(labels)}
                      role="button"
                      tabIndex={0}
                      {...events}
                      data-dim={!active}
                      data-live={!!active && inspecting && !reduced}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault()
                          events.onClick()
                        }
                      }}
                    >
                      <defs>
                        <linearGradient id={id} gradientUnits="userSpaceOnUse" x1="0" x2="100">
                          <stop stopColor={color(i, labels[0])} />
                          <stop offset="100%" stopColor={color(i + 1, labels[1])} />
                        </linearGradient>
                      </defs>
                      <path
                        d={path}
                        stroke="transparent"
                        strokeWidth={Math.max(10, 1 + 14 * Math.sqrt(weight / data.total))}
                        vectorEffect="non-scaling-stroke"
                      />
                      <motion.path
                        d={path}
                        stroke={'url(#' + id + ')'}
                        vectorEffect="non-scaling-stroke"
                        className="ds-traffic-track"
                        initial={false}
                        animate={{ strokeWidth: width }}
                        transition={transition}
                      />
                      <path
                        d={path}
                        stroke={'url(#' + id + ')'}
                        vectorEffect="non-scaling-stroke"
                        className="ds-traffic-pulse"
                      />
                    </g>
                  )
                })}
              </motion.svg>
            )}
          </Fragment>
        ))}
      </div>
      <small aria-live="polite" className="ds-traffic-hint">
        {over && lit
          ? over.names.join(' → ') +
            ' · ' +
            format(lit.nodes[over.i].find((n) => n.name === over.names[0])?.value ?? 0)
          : inspecting
            ? 'Select another stop to narrow the route. Escape clears it.'
            : 'Select a stop or stream to trace a route.'}
      </small>
    </div>
  )
}
