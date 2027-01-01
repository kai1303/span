import { useLayoutEffect, useId, useRef, useState, type ReactNode } from 'react'
import { motion, useInView } from 'motion/react'
import { Tooltip } from './primitives'
import { useControlMotion } from './motion'
import {
  connectionLayout,
  highlightedSteps,
  width,
  viewHeight,
  type Side,
  placedNode,
  moveNode,
  type Coordinates,
} from './connectionLayout'
import { ConnectionHub, type HubProps } from './ConnectionHub'
import './connection-map.css'

type Signal = 'active' | 'running' | 'paused' | 'error' | 'preview'
type Node = {
  signal?: Signal
  caption?: string
  compactLabel?: string
  action?: boolean
  disabled?: boolean
  id: string
  label: string
  icon: ReactNode
  hint?: string
  color?: string
}
type Source = Node & {
  targets: readonly string[]
  state: 'connected' | 'available' | 'planned'
  pending?: boolean
  flowing?: boolean
  outbound?: { id: string; target: string; phase: 'sent' | 'sending' | 'queued' | 'failed'; only?: boolean }
}
type Props = {
  sources: readonly Source[]
  destinations: readonly Node[]
  steps?: readonly (Node & { via?: Node & { group?: string }; targets: readonly string[] })[]
  positions?: Record<string, Coordinates>
  onMove?: (id: string, point: [number, number]) => void
  columns?: readonly [string, string, string, string]
  label?: string
  onSelect: (id: string) => void
  selected?: string
}

const spring = { type: 'spring', stiffness: 460, damping: 30 } as const
export function ConnectionMap(props: Props | HubProps) {
  return 'hub' in props ? <ConnectionHub {...props} /> : <RouteMap {...props} />
}
function RouteMap({
  sources,
  destinations,
  onSelect,
  selected,
  steps = [],
  columns,
  positions,
  onMove,
  label = 'Connection map',
}: Props) {
  const map = useRef<HTMLDivElement>(null)
  const drag = useRef<{ origin: Coordinates; x: number; y: number; pointer: number } | undefined>(undefined)
  const visible = useInView(map)
  const prefix = useId()
  const [hover, point] = useState('')
  const [focus, highlight] = useState('')
  const candidate = hover || focus || selected
  const staged = steps.length > 0
  const [compact, setCompact] = useState(false)
  useLayoutEffect(() => {
    if (!staged) return
    const element = map.current!
    const resize = () => setCompact(element.clientWidth <= 670)
    resize()
    const observer = new ResizeObserver(resize)
    observer.observe(element)
    return () => observer.disconnect()
  }, [staged])
  const via = steps.flatMap((s) => (s.via ? [s.via] : []))
  const active = [...sources, ...steps, ...via, ...destinations].some((s) => s.id === candidate)
    ? candidate
    : undefined
  const { reduced, transition } = useControlMotion()
  const travel = { ...transition, duration: reduced ? 0 : 0.3 }
  const {
    height: automaticHeight,
    position: automaticPosition,
    path: draw,
  } = connectionLayout(sources, steps, destinations, compact)
  const height = positions ? 238 : automaticHeight
  const position = (side: Side, i: number) => {
    const item =
      side === 'left'
        ? sources[i]
        : side === 'right'
          ? destinations[i]
          : side === 'via'
            ? steps[i]?.via
            : steps[i]
    const point = item && positions?.[item.id]
    return point ? placedNode(point) : automaticPosition(side, i)
  }
  const movement = positions ? { duration: 0 } : travel
  const lit = new Set<string>()
  const routeSteps = highlightedSteps(sources, steps, active)
  const ends = new Map<string, { x: number; y: number; node: Node; step?: string }>(
    destinations.map((node, i) => {
      const { x, y, size = 0 } = position('right', i)
      return [node.id, { x: x - size / 2, y, node }]
    }),
  )
  const starts: { source: Source; x: number; y: number; step?: string }[] = []
  for (const [i, step] of steps.entries()) {
    const add = (node: Node, side: 'via' | 'center', targets: readonly string[]) => {
      const { x, y, size = 0 } = position(side, i)
      ends.set(node.id, { x: x - size / 2, y, node, step: step.id })
      starts.push({
        x: x + size / 2,
        y,
        source: { ...node, state: 'connected', signal: step.signal, targets },
        step: step.id,
      })
    }
    if (step.via) add({ ...step.via, signal: step.signal }, 'via', [step.id])
    add(step, 'center', step.targets)
  }
  const first = new Map(steps.map((step) => [step.id, step.via?.id ?? step.id]))
  sources.forEach((source, i) => {
    const { x, y, size = 0 } = position('left', i)
    starts.push({ source, x: x + size / 2, y })
  })
  const edges = starts.flatMap((start, i) => {
    const { source } = start
    return source.targets.flatMap((id, j) => {
      const target = start.step ? id : (first.get(id) ?? id)
      const end = ends.get(target)
      if (!end) return []
      const step = start.step ?? end.step
      const match = positions
        ? active === source.id || active === target
        : step
          ? routeSteps.has(step)
          : active === source.id || active === target
      if (match) {
        lit.add(source.id)
        lit.add(target)
      }
      const reverse = positions && positions[source.id]?.[0] > positions[target]?.[0]
      const path = draw(
        reverse ? { ...start, x: start.x - placedNode([0, 0]).size } : start,
        reverse ? { ...end, x: end.x + placedNode([0, 0]).size } : end,
        !!step || !!positions,
        match && !reduced,
      )
      const signal = positions && end.node.signal === 'error' ? 'error' : (source.signal ?? end.node.signal)
      const flowing = signal ? signal === 'running' : (source.flowing ?? source.state === 'connected')
      const outbound = source.outbound?.target === target ? source.outbound : undefined
      const pulse = signal
        ? signal === 'running'
          ? 'pending'
          : match && signal === 'active'
            ? 'highlight'
            : undefined
        : outbound?.only
          ? undefined
          : source.pending
            ? 'pending'
            : match
              ? 'highlight'
              : flowing
                ? 'flow'
                : undefined
      return [
        {
          gradient: prefix + '-' + i + '-' + j,
          from: source.color ?? '#78a7ff',
          signal,
          flowing,
          to: end.node.color ?? (j % 2 ? '#bc92ff' : '#68c8ad'),
          x1: start.x,
          x2: end.x,
          pulse,
          outbound,
          delay: 0.76 + ((i * 0.53 + j * 0.97) % 2.1),
          source,
          target,
          match,
          path,
        },
      ]
    })
  })
  function node(item: Node, i: number, side: Side) {
    const right = side === 'right'
    const center = side === 'center' || side === 'via'
    const { x, y, size } = position(side, i)
    const current = active === item.id
    const related = !current && lit.has(item.id)
    const positionStyle = { left: (x / width) * 100 + '%', top: (y / viewHeight) * 100 + '%' }
    const scale =
      reduced || positions ? 1 : current ? (center ? 1.035 : 1.09) : related ? (center ? 1.015 : 1.045) : 1
    return (
      <Tooltip
        key={item.id}
        className="cm-node"
        style={size ? { width: (size / width) * 100 + '%' } : undefined}
        data-motion-control={undefined}
        data-side={positions ? 'center' : side}
        data-signal={item.signal}
        disabled={item.disabled}
        data-muted={!positions && !!active && !current && !lit.has(item.id)}
        data-active={current}
        data-related={related}
        initial={reduced ? false : { ...positionStyle, scale: 0.94, opacity: 0 }}
        animate={{ ...positionStyle, scale, opacity: 1 }}
        transition={{ ...movement, opacity: transition, scale: reduced ? transition : spring }}
        whileTap={reduced ? undefined : { scale: 0.98 }}
        hint={item.hint ?? item.label}
        aria-label={item.hint ?? item.label}
        onPointerDown={
          onMove &&
          ((e) => {
            const origin = positions?.[item.id]
            if (!origin || e.button !== 0 || !e.isPrimary) return
            drag.current = { origin, x: e.clientX, y: e.clientY, pointer: e.pointerId }
            e.currentTarget.setPointerCapture(e.pointerId)
          })
        }
        onPointerMove={
          onMove &&
          ((e) => {
            const start = drag.current
            if (!start || start.pointer !== e.pointerId || !e.currentTarget.hasPointerCapture(e.pointerId))
              return
            const bounds = map.current!.getBoundingClientRect()
            const dx = e.clientX - start.x,
              dy = e.clientY - start.y
            if (Math.abs(dx) + Math.abs(dy) < 2) return
            onMove(item.id, moveNode(start.origin, (dx * 812) / bounds.width, (dy * 302) / bounds.height))
          })
        }
        onLostPointerCapture={
          onMove &&
          (() => {
            drag.current = undefined
          })
        }
        onKeyDown={
          onMove &&
          ((e) => {
            const point = positions?.[item.id]
            if (!point || !['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) return
            e.preventDefault()
            onMove(
              item.id,
              moveNode(
                point,
                e.key === 'ArrowRight' ? 10 : e.key === 'ArrowLeft' ? -10 : 0,
                e.key === 'ArrowDown' ? 10 : e.key === 'ArrowUp' ? -10 : 0,
              ),
            )
          })
        }
        aria-pressed={
          positions
            ? selected === item.id
            : !item.action && (right || selected === item.id)
              ? selected === item.id
              : undefined
        }
        onPointerEnter={(e) => {
          if (e.pointerType !== 'touch') point(item.id)
        }}
        onPointerLeave={() => point('')}
        onFocus={(e) => {
          if (e.currentTarget.matches(':focus-visible')) {
            point('')
            highlight(item.id)
          }
        }}
        onBlur={() => highlight('')}
        onClick={() => {
          point('')
          onSelect(item.id)
        }}
      >
        {item.icon}
        {positions && <span className="cm-compact-label">{item.compactLabel ?? item.label}</span>}
        <span className="cm-title">
          {item.label}
          {item.caption && <small>{item.caption}</small>}
        </span>
      </Tooltip>
    )
  }
  return (
    <motion.div
      ref={map}
      className="cm-map"
      role="group"
      aria-label={label}
      data-staged={staged && !positions}
      data-positioned={!!positions}
      data-movable={!!onMove}
      initial={false}
      animate={{ height }}
      transition={movement}
    >
      {staged &&
        columns &&
        (['left', 'via', 'center', 'right'] as const).map((side, i) => (
          <span
            key={side}
            className="cm-column"
            data-side={side}
            aria-hidden="true"
            style={{ left: (position(side, 0).x / width) * 100 + '%' }}
          >
            {columns[i]}
          </span>
        ))}
      <motion.svg
        viewBox={`0 0 ${width} ${viewHeight}`}
        preserveAspectRatio="none"
        aria-hidden="true"
        className="cm-paths"
        initial={reduced ? false : { clipPath: 'inset(0% 80% 0% 0%)' }}
        animate={{ clipPath: 'inset(0% 0% 0% 0%)' }}
        transition={{ ...transition, duration: reduced ? 0 : 0.75 }}
      >
        <defs>
          {edges.map(({ gradient, from, to, x1, x2 }) => (
            <linearGradient key={gradient} id={gradient} gradientUnits="userSpaceOnUse" x1={x1} x2={x2}>
              <stop offset="0%" stopColor={from} />
              <stop offset="100%" stopColor={to} />
            </linearGradient>
          ))}
        </defs>
        {edges
          .sort(
            (a, b) =>
              Number(a.match) - Number(b.match) ||
              Number(a.source.state === 'connected') - Number(b.source.state === 'connected'),
          )
          .map(({ source, target, path, match, gradient, pulse, delay, from, outbound, signal, flowing }) => (
            <motion.g
              key={source.id + ':' + target}
              initial={reduced ? false : { opacity: 0 }}
              animate={{ opacity: active && !match ? (positions ? 0.6 : 0.1) : 1 }}
              transition={transition}
            >
              <motion.path
                initial={false}
                animate={{ d: path }}
                transition={movement}
                vectorEffect="non-scaling-stroke"
                stroke={
                  signal === 'error' || outbound?.phase === 'failed'
                    ? '#cf747f'
                    : outbound?.phase === 'queued'
                      ? '#d5a657'
                      : outbound?.only || (outbound && reduced)
                        ? '#bc92ff'
                        : `url(#${gradient})`
                }
                strokeDasharray={outbound?.phase === 'failed' ? '4 4' : undefined}
                data-state={source.state}
                data-signal={signal}
                data-highlight={match}
              />
              {!reduced && visible && pulse && (
                <motion.path
                  key={pulse}
                  className="cm-trace"
                  data-pulse={pulse}
                  vectorEffect="non-scaling-stroke"
                  stroke={`url(#${gradient})`}
                  color={from}
                  initial={{ d: path, pathLength: 0.058, pathOffset: 0, opacity: 0 }}
                  animate={{ d: path, pathOffset: 1, opacity: [0, 1, 1, 0] }}
                  transition={{
                    duration: pulse === 'pending' ? 1.12 : pulse === 'highlight' ? 1.3 : 2.15,
                    delay: pulse === 'flow' ? delay : 0,
                    ease: 'linear',
                    times: [0, 0.09, 0.91, 1],
                    repeat: pulse === 'highlight' && !flowing ? 0 : Infinity,
                    repeatDelay: pulse === 'flow' ? 0.85 : 0.25,
                    d: movement,
                  }}
                />
              )}
              {!reduced &&
                visible &&
                outbound &&
                (outbound.phase === 'sending' || outbound.phase === 'sent') && (
                  <motion.path
                    key={outbound.id + outbound.phase}
                    className="cm-trace"
                    data-pulse="outbound"
                    vectorEffect="non-scaling-stroke"
                    stroke="#bc92ff"
                    color="#9663ff"
                    initial={{ d: path, pathLength: 0.075, pathOffset: 1, opacity: 0 }}
                    animate={{ d: path, pathOffset: 0, opacity: [0, 1, 1, 0] }}
                    transition={{
                      duration: 1.4,
                      ease: 'linear',
                      times: [0, 0.09, 0.91, 1],
                      repeat: outbound.phase === 'sending' ? Infinity : 0,
                      repeatDelay: 0.28,
                      d: movement,
                    }}
                  />
                )}
            </motion.g>
          ))}
      </motion.svg>
      {sources.map((n, i) => node(n, i, 'left'))}
      {steps.map((n, i) => n.via && node(n.via, i, 'via'))}
      {steps.map((n, i) => node(n, i, 'center'))}
      {destinations.map((n, i) => node(n, i, 'right'))}
    </motion.div>
  )
}
