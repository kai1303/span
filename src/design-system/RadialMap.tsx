import { memo, useEffect, useId, useMemo, useState, type ReactNode } from 'react'
import { AnimatePresence, motion, useIsPresent, type MotionValue } from 'motion/react'
import { ArrowLeft, CircleDotDashed, Maximize, Minus, Plus, Waypoints, type LucideIcon } from 'lucide-react'
import { Button, Switcher, Tooltip } from './primitives'
import { useControlMotion } from './motion'
import { labelLines, placeNetwork } from './mapLabels'
import { useMapCamera, useMapViewport } from './useMapCamera'
import {
  directNeighbors,
  networkLayout,
  radialLayout,
  chord,
  freeCurve,
  type MapLink,
  type MapNode,
  type MapPoint,
} from './radialLayout'
import { mapFlow, type FlowFocus } from './mapFlow'
import './radial-map.css'

type Node = MapNode & { icon?: LucideIcon; color: string; sectorColor?: string }
type Props = {
  nodes: Node[]
  links: MapLink[]
  emphasis?: { ids: ReadonlySet<string>; links: ReadonlySet<MapLink> }
  ambient?: boolean
  attention?: ReadonlyMap<string, string>
  preview?: MotionValue<readonly string[]>
  flow?: FlowFocus
  onBranchSelect?: (group: string, label: string) => void
  selected?: string
  onSelect: (id?: string) => void
  onHighlight?: (id?: string) => void
  label: string
}
function rotation(angle: number) {
  const degrees = (angle * 180) / Math.PI
  return degrees > 90 ? degrees - 180 : degrees
}

// Only the current preview should dim the map while the previous one fades away.
function PreviewHighlight({ id, children }: { id: string; children: ReactNode }) {
  const present = useIsPresent()
  const { reduced, transition } = useControlMotion()
  return (
    <motion.g
      className="ds-radial-highlight ds-radial-preview"
      data-preview={present || undefined}
      data-highlight={id}
      initial={reduced ? false : { opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={transition}
    >
      {children}
    </motion.g>
  )
}

// Keep pointer updates local so the camera and animated node children stay untouched.
function NodeLayer({
  children,
  preview,
  projection,
  positions,
  links,
  size,
  curve,
  highlightWidth,
  strokes,
  onHighlight,
}: {
  children: ReactNode
  preview?: Props['preview']
  projection?: ReturnType<typeof mapFlow>
  positions: ReadonlyMap<string, MapPoint>
  links: MapLink[]
  size: number
  curve: typeof chord
  highlightWidth: number
  strokes: Map<string, Map<string, string>>
  onHighlight: Props['onHighlight']
}) {
  const [active, highlight] = useState<string>()
  const [external, setExternal] = useState<readonly string[]>([])
  useEffect(() => {
    setExternal(preview?.get() ?? [])
    return preview?.on('change', setExternal)
  }, [preview])
  const { reduced } = useControlMotion()
  useEffect(() => {
    onHighlight?.(active)
  }, [active, onHighlight])
  useEffect(() => () => onHighlight?.(undefined), [onHighlight])
  function drawHighlight(active: string) {
    const origin = positions.get(active)
    if (!origin) return null
    const block = projection?.positions.get(active)
    const shapes = (
      <>
        {projection
          ? links.map(({ from, to }, index) =>
              from === active || to === active ? (
                <path
                  key={index}
                  d={projection.lanes[index].d}
                  stroke={strokes.get(from)?.get(to)}
                  strokeWidth={projection.lanes[index].width}
                />
              ) : null,
            )
          : [...directNeighbors(active, links)].map((id) => {
              const p = positions.get(id)
              return (
                p && (
                  <g key={id}>
                    <path d={curve(origin, p)} stroke={strokes.get(active)?.get(id)} strokeOpacity={0.95} />
                    <circle cx={p.x} cy={p.y} r={size * 0.59} strokeWidth={1} strokeOpacity={0.8} />
                  </g>
                )
              )
            })}
        {!projection && (
          <circle
            cx={origin.x}
            cy={origin.y}
            r={size * (external.length ? 1.15 : 0.86)}
            strokeWidth={2.5}
            fill="var(--canvas)"
          />
        )}
        {projection && block && !!external.length && (
          <rect
            x={block.x - 5 * projection.unit}
            y={block.y - block.size / 2}
            width={10 * projection.unit}
            height={block.size}
            rx={2}
            strokeWidth={2}
          />
        )}
      </>
    )
    if (external.length) {
      return (
        <PreviewHighlight key={active} id={active}>
          {shapes}
        </PreviewHighlight>
      )
    }
    return (
      <g className="ds-radial-highlight" data-highlight={active}>
        {shapes}
      </g>
    )
  }
  return (
    <g
      onPointerMove={(event) => {
        if (event.pointerType === 'touch' || event.buttons) return
        const id = (event.target as Element).closest('[data-node]')?.getAttribute('data-node')
        if (id && id !== active) highlight(id)
      }}
      onPointerLeave={() => highlight(undefined)}
      onPointerDown={() => highlight(undefined)}
      onFocus={(event) => {
        if (event.target.matches(':focus-visible'))
          highlight(event.target.getAttribute('data-node') ?? undefined)
      }}
      onBlur={() => highlight(undefined)}
      onKeyDown={(event) => {
        if (['Escape', 'Enter', ' '].includes(event.key)) highlight(undefined)
      }}
    >
      <g
        pointerEvents="none"
        aria-hidden="true"
        fill="none"
        stroke="var(--text)"
        strokeWidth={highlightWidth}
      >
        {preview && !reduced ? (
          <AnimatePresence initial={false}>{external.map(drawHighlight)}</AnimatePresence>
        ) : (
          external.map(drawHighlight)
        )}
        {!external.length && active && drawHighlight(active)}
      </g>
      {children}
    </g>
  )
}

// Cache the last free layout across ring switches and incremental data refreshes.
function usePositions(nodes: Node[], links: MapLink[], ring: ReturnType<typeof radialLayout>, free: boolean) {
  const [network, cache] = useState<{
    ring: typeof ring
    links: MapLink[]
    anchors: ReturnType<typeof networkLayout>
    positions: ReturnType<typeof placeNetwork>
  }>()
  if (!free) return ring.positions
  if (network?.ring === ring && network.links === links) return network.positions
  const anchors = networkLayout(nodes, links, ring, network?.anchors)
  const positions = placeNetwork(nodes, links, anchors, network?.positions)
  cache({ ring, links, anchors, positions })
  return positions
}

const NodeIcon = memo(function NodeIcon({ icon: Icon }: { icon: LucideIcon }) {
  return <Icon x="-10" y="-10" size={20} color="var(--canvas)" strokeWidth={2} />
})

const FreeNames = memo(function FreeNames({
  positions,
}: {
  positions: ReadonlyMap<string, MapPoint & { lines?: string[] }>
}) {
  return (
    <g
      className="ds-radial-names ds-radial-free-names"
      pointerEvents="none"
      aria-hidden="true"
      textAnchor="middle"
    >
      {[...positions].map(([id, { x, y, lines }]) =>
        lines?.length ? (
          <text key={id} data-name={id} x={x} y={y + 22}>
            {lines.map((line, i) => (
              <tspan
                key={i}
                x={x}
                y={y + 22 + i * 11}
                dy=".34em"
                lengthAdjust="spacingAndGlyphs"
                textLength={line.length >= 15 ? 84 : undefined}
              >
                {line}
              </tspan>
            ))}
          </text>
        ) : null,
      )}
    </g>
  )
})

const tripSeconds = 3.3

// Give each pulse its own set of routes. Only the finished pulse re-renders between trips.
function AmbientPulse({ routes, delay, width }: { routes: string[]; delay: number; width: number }) {
  const [trip, advance] = useState(0)
  const d = routes[trip % routes.length]
  return (
    <g
      className="ds-radial-ambient"
      aria-hidden="true"
      fill="none"
      stroke="#fff"
      strokeLinecap="round"
      opacity={0}
      style={{ animationDuration: tripSeconds + 's', animationDelay: delay + 's' }}
      onAnimationIteration={() => advance((i) => i + 1)}
    >
      <path d={d} pathLength={1} strokeWidth={width * 2.2} strokeOpacity={0.16} />
      <path d={d} pathLength={1} strokeWidth={width} />
    </g>
  )
}

export const RadialMap = memo(function RadialMap({
  nodes,
  links,
  ambient,
  attention,
  preview,
  emphasis,
  flow,
  onBranchSelect,
  selected,
  onSelect,
  onHighlight,
  label,
}: Props) {
  const [layout, setLayout] = useState<'Ring' | 'Free'>('Ring')
  const [focused, focus] = useState<{ name: string; branch?: string }>()
  const { reduced, reveal } = useControlMotion()
  const ring = useMemo(() => radialLayout(nodes), [nodes])
  const free = layout === 'Free'
  const overview = usePositions(nodes, links, ring, free)
  const record = selected ? nodes.find((n) => n.id === selected) : undefined
  const flat = !free && !!flow
  const center = flat ? undefined : record?.id
  const hub = !flat && !free && !center ? ring.hubs.find((h) => h.name === focused?.name) : undefined
  const branch = hub?.limbs.find((b) => b.label === focused?.branch)
  const group = focused?.branch !== undefined && !branch ? undefined : hub?.name
  const sector =
    group && branch
      ? { name: JSON.stringify([group, branch.label]), focus: branch.focus }
      : group
        ? hub
        : undefined
  const members = useMemo(
    () =>
      group ? new Set((branch?.rows ?? nodes.filter((n) => n.group === group)).map((n) => n.id)) : undefined,
    [group, branch, nodes],
  )
  const viewport = useMapViewport()
  const neighbors = useMemo(
    () => (center ? directNeighbors(center, links) : new Set<string>()),
    [center, links],
  )
  const camera = useMapCamera(
    viewport,
    !free,
    center,
    center ? overview.get(center) : undefined,
    sector,
    flat,
  )
  const projection = useMemo(
    () => (flat ? mapFlow(nodes, links, flow, viewport.width, viewport.height, camera.unit) : undefined),
    [flat, nodes, links, flow, viewport.width, viewport.height, camera.unit],
  )
  const positions = projection?.positions ?? overview
  const curve = free ? freeCurve : chord
  const linkWidth = free ? 1 : 4
  const highlightWidth = free ? 1.65 : 4.8
  const mapId = useId()
  const { background, gradients, strokes, routes, selectedPaths } = useMemo(() => {
    const colors = new Map(nodes.map((n) => [n.id, n.sectorColor ?? n.color]))
    const gradients: ReactNode[] = []
    const routes: string[] = []
    const selectedPaths: { id: string; d: string; stroke: string }[] = []
    const strokes = new Map(nodes.map((n) => [n.id, new Map<string, string>()]))
    const background = links.map(({ from, to }, i) => {
      const a = positions.get(from),
        b = positions.get(to)
      if (!a || !b) return null
      const start = colors.get(from)!
      const end = colors.get(to)!
      let stroke = start
      // Anchor each end to its sector even when highlighting the link in reverse.
      if (start !== end) {
        const id = `${mapId}-link-${i}`
        gradients.push(
          <linearGradient key={id} id={id} gradientUnits="userSpaceOnUse" x1={a.x} y1={a.y} x2={b.x} y2={b.y}>
            <stop offset="15%" stopColor={start} />
            <stop offset="85%" stopColor={end} />
          </linearGradient>,
        )
        stroke = `url(#${id})`
      }
      strokes.get(from)!.set(to, stroke)
      strokes.get(to)!.set(from, stroke)
      const traced = emphasis?.links.has(links[i])
      const unrelated = emphasis ? !traced : members && !members.has(from) && !members.has(to)
      const lane = projection?.lanes[i]
      const d = lane?.d ?? curve(a, b)
      if (!center && !unrelated) routes.push(d)
      return (
        <path
          key={i}
          d={d}
          stroke={stroke}
          data-traced={traced || undefined}
          data-lane={lane ? true : undefined}
          data-direct={lane?.direct || undefined}
          strokeWidth={traced ? highlightWidth * 1.5 : (lane?.width ?? linkWidth)}
          strokeOpacity={traced ? 1 : lane ? (lane.direct ? 0.62 : lane.loop ? 0.18 : 0.37) : undefined}
          opacity={unrelated ? 0.12 : 1}
        />
      )
    })
    if (center) {
      const origin = positions.get(center)!
      for (const id of neighbors) {
        const target = positions.get(id)
        const stroke = strokes.get(center)?.get(id)
        if (!target || !stroke) continue
        const d = curve(origin, target)
        routes.push(d)
        selectedPaths.push({ id, d, stroke })
      }
    }
    return { background, gradients, strokes, routes, selectedPaths }
  }, [
    mapId,
    nodes,
    links,
    positions,
    curve,
    members,
    center,
    neighbors,
    projection,
    linkWidth,
    emphasis,
    highlightWidth,
  ])
  const pulses = useMemo(() => {
    if (!ambient || reduced || flat) return []
    const count = Math.min(center || group ? 3 : 6, Math.ceil(routes.length / 3))
    return Array.from({ length: count }, (_, i) =>
      routes.slice((i * routes.length) / count, ((i + 1) * routes.length) / count),
    )
  }, [ambient, reduced, routes, center, group, flat])
  const sectorColors = new Map(nodes.map((n) => [n.group, n.sectorColor ?? n.color]))
  function reset() {
    focus(undefined)
    onSelect()
    camera.reset()
  }
  const [cursor, setCursor] = useState<string>()
  const navigable = members ? nodes.filter((n) => members.has(n.id)) : nodes
  const activeGroups = new Set(navigable.map((n) => n.group))
  const stop = cursor && navigable.some((n) => n.id === cursor) ? cursor : (center ?? navigable[0]?.id)
  return (
    <motion.div
      {...reveal}
      className="ds-radial"
      data-ring={!free || undefined}
      data-flat={flat || undefined}
      onKeyDown={(e) => {
        if (e.key === 'Escape') reset()
        if (flat) return
        if (e.key === '+' || e.key === '=') camera.zoom(1.35)
        if (e.key === '-') camera.zoom(1 / 1.35)
      }}
    >
      <motion.svg
        className="ds-radial-canvas"
        role="group"
        aria-label={label}
        ref={camera.ref}
        viewBox={camera.viewBox}
        {...(flat ? {} : camera.handlers)}
        onClick={() => {
          if (center || group) reset()
        }}
      >
        <defs>{gradients}</defs>
        <g className="ds-radial-background" pointerEvents="none">
          <g
            className="ds-radial-links"
            fill="none"
            strokeOpacity={free ? 0.38 : 0.28}
            strokeWidth={linkWidth}
            opacity={center ? 0.26 : 1}
          >
            {background}
          </g>
          {selectedPaths.map(({ id, d, stroke }, i) => (
            <g key={JSON.stringify([center, id])} fill="none">
              <path
                className="ds-radial-spoke"
                pathLength={1}
                d={d}
                stroke={stroke}
                strokeWidth={highlightWidth}
                opacity={0.76}
              />
              {!reduced && (
                <path
                  className="ds-radial-pulse"
                  pathLength={1}
                  d={d}
                  stroke="#fff"
                  strokeWidth={highlightWidth * 1.35}
                  strokeLinecap="round"
                  opacity={0}
                  style={{ animationDelay: 0.34 + (i / selectedPaths.length) * 0.12 + 's' }}
                />
              )}
            </g>
          ))}
          {pulses.map((paths, i) => (
            <AmbientPulse
              key={JSON.stringify([layout, center, group, i])}
              routes={paths}
              delay={(center ? 1.2 : 0.35) + (i * tripSeconds) / pulses.length}
              width={center ? highlightWidth : free ? 3 : 4}
            />
          ))}
        </g>
        {free && <FreeNames positions={positions} />}
        {projection && (
          <g
            key={selected ?? flow?.title}
            className="ds-flow-headings"
            pointerEvents="none"
            aria-hidden="true"
            fontSize={camera.unit * 11}
          >
            {projection.headers.map(({ x, label }, i) => (
              <text
                key={i}
                x={x}
                y={(-viewport.height / 2 + 20) * camera.unit}
                textAnchor={
                  projection.compact
                    ? i === projection.headers.length - 1
                      ? 'end'
                      : 'start'
                    : i === 0
                      ? 'end'
                      : 'start'
                }
              >
                {label}
              </text>
            ))}
            {projection.captions.map(({ x, y, label }) => (
              <text key={label} className="ds-flow-relation" x={x} y={y} dy=".34em" textAnchor="middle">
                {label}
              </text>
            ))}
          </g>
        )}
        <NodeLayer
          preview={preview}
          onHighlight={onHighlight}
          projection={projection}
          highlightWidth={highlightWidth}
          strokes={strokes}
          curve={curve}
          positions={positions}
          links={links}
          size={free ? 28 : ring.spacing}
        >
          {nodes.map((node, index) => {
            const { id, label, icon: Icon, color } = node
            const alert = attention?.get(id)
            const p = positions.get(id)!
            const main = id === center
            // Keep the stretching bars vertical throughout the morph. The outer
            // rotation still aligns the larger hit area with each ring segment.
            const angle = projection ? 0 : rotation(p.angle)
            const neighbor = neighbors.has(id)
            const block = projection?.positions.get(id)
            const room = free ? 42 : (block?.room ?? ring.slots.get(id)!)
            const size = free ? 28 : Math.min(16, room)
            const scale = block ? `${(6 * camera.unit) / 18}, ${block.size / 18}` : String(size / 24)
            const first = block?.level === 0
            const budget = projection
              ? first
                ? Math.min(134, viewport.width * 0.155) - 16
                : block?.level === projection.headers.length - 1 && !projection.compact
                  ? Math.min(152, viewport.width * 0.146) - 18
                  : projection.gap - 23
              : 0
            const chars = Math.max(3, Math.floor(budget / 6))
            const lines = block?.label
              ? first && room > 34 * camera.unit
                ? labelLines(label, chars)
                : [label]
              : []
            const choose = () => {
              focus(undefined)
              setCursor(id)
              onSelect(selected === id ? undefined : id)
            }
            return (
              <g
                key={id}
                role="button"
                tabIndex={id === stop ? 0 : -1}
                aria-label={label}
                aria-pressed={id === selected}
                className="ds-radial-point"
                data-node={id}
                data-attention={!!alert || undefined}
                data-traced={emphasis?.ids.has(id) || undefined}
                data-marker={block ? true : undefined}
                data-stage={block?.level}
                data-unlinked={projection?.separate.has(id) || undefined}
                aria-description={
                  [
                    alert && 'Needs attention · ' + alert,
                    projection?.separate.has(id) ? 'Outside this network' : flow?.relations.get(id),
                  ]
                    .filter(Boolean)
                    .join('. ') || undefined
                }
                data-center={main || undefined}
                data-neighbor={neighbor || undefined}
                color={block ? (node.sectorColor ?? color) : color}
                style={{
                  transform: `translate(${p.x}px, ${p.y}px) rotate(${angle}deg)`,
                  opacity: emphasis
                    ? emphasis.ids.has(id)
                      ? 1
                      : 0.3
                    : (members && !members.has(id)) || (center && !main && !neighbor)
                      ? 0.42
                      : 1,
                }}
                onClick={(e) => {
                  e.stopPropagation()
                  choose()
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    choose()
                    return
                  }
                  if (['ArrowRight', 'ArrowLeft', 'ArrowUp', 'ArrowDown'].includes(e.key)) {
                    e.preventDefault()
                    const points = camera.ref.current!.querySelectorAll<SVGGElement>('.ds-radial-point')
                    const index = navigable.findIndex((n) => n.id === id)
                    const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : -1
                    let next = navigable[(index + navigable.length + step) % navigable.length]
                    if (projection && block) {
                      const { columns } = projection
                      const vertical = e.key === 'ArrowDown' || e.key === 'ArrowUp'
                      const col = columns[block.level]
                      const other = columns[(block.level + step + columns.length) % columns.length]
                      const dest = vertical
                        ? col[(col.indexOf(block) + step + col.length) % col.length]
                        : other.reduce((best, item) =>
                            Math.abs(item.y - block.y) < Math.abs(best.y - block.y) ? item : best,
                          )
                      next = nodes.find((n) => n.id === dest.id)!
                    }
                    points[nodes.indexOf(next)].focus({ preventScroll: true })
                  }
                }}
                onFocus={(e) => {
                  if (e.currentTarget.matches(':focus-visible')) setCursor(id)
                }}
              >
                {block && (
                  <title>
                    {[label, projection?.separate.has(id) ? 'No path to focus' : flow?.relations.get(id)]
                      .filter(Boolean)
                      .join(' · ')}
                  </title>
                )}
                <rect
                  className="ds-radial-hit"
                  x={projection ? -Math.min(20, projection.gap / 3) * camera.unit : -18}
                  y={-room / 2}
                  width={projection ? Math.min(40, (projection.gap * 2) / 3) * camera.unit : 36}
                  height={room}
                  fill="transparent"
                />
                <g
                  pointerEvents="none"
                  style={{ transform: `rotate(${Icon ? 0 : -angle}deg) scale(${scale})` }}
                >
                  {alert && !block && (
                    <>
                      <circle className="ds-radial-alert" r={15} />
                      {!reduced && (
                        <circle
                          className="ds-radial-alert ds-radial-alert-pulse"
                          r={15}
                          style={{ animationDelay: -(index % 8) * 0.3 + 's' }}
                        />
                      )}
                    </>
                  )}
                  {main && (
                    <circle r={Icon ? 17 : 14} stroke="var(--text)" strokeWidth={2} fill="var(--canvas)" />
                  )}
                  {Icon ? (
                    <>
                      <rect
                        x="-12"
                        y="-12"
                        width="24"
                        height="24"
                        rx={6}
                        fill="currentColor"
                        fillOpacity={main || neighbor ? 1 : 0.89}
                        stroke="var(--canvas)"
                        strokeWidth=".6"
                      />
                      <NodeIcon icon={Icon} />
                    </>
                  ) : (
                    <rect
                      className="ds-radial-dot"
                      x={-9}
                      y={-9}
                      width={18}
                      height={18}
                      rx={block ? 1.5 : 9}
                      fill="currentColor"
                      stroke="var(--canvas)"
                      vectorEffect="non-scaling-stroke"
                      strokeWidth={block ? 0.4 : 0.65}
                    />
                  )}
                </g>
                {lines.map((line, index) => (
                  <text
                    key={block!.level + '-' + index}
                    aria-hidden="true"
                    className="ds-flow-record"
                    x={(first ? -10 : 10) * camera.unit}
                    y={(index - (lines.length - 1) / 2) * 17 * camera.unit}
                    dy=".34em"
                    fontSize={(first ? 12 : 11) * camera.unit}
                    textAnchor={first ? 'end' : 'start'}
                  >
                    {line.length > chars ? line.slice(0, chars - 1).trimEnd() + '…' : line}
                  </text>
                ))}
              </g>
            )
          })}
        </NodeLayer>
        {!free && (
          <g className="ds-radial-names" aria-hidden={flat || undefined} textAnchor="middle">
            {ring.hubs.map(({ name, limbs, title, band }) => {
              // Follow the rim while keeping text upright on the lower half.
              const tangent = (((title.angle * 180) / Math.PI + 180) % 180) - 90
              const controls = (label?: string) => {
                const pressed = group === name && branch?.label === label
                const toggle = () => {
                  if (label && onBranchSelect) {
                    focus(undefined)
                    onBranchSelect(name, label)
                    return
                  }
                  onSelect()
                  focus(pressed ? undefined : { name, branch: label })
                }
                return {
                  role: 'button',
                  tabIndex: flat ? -1 : 0,
                  'aria-label': 'Focus ' + (label ?? name),
                  'aria-pressed': pressed,
                  onClick(e: React.MouseEvent) {
                    e.stopPropagation()
                    toggle()
                  },
                  onKeyDown(e: React.KeyboardEvent) {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      toggle()
                    }
                  },
                }
              }
              return (
                <g
                  className="ds-radial-sector"
                  key={name}
                  color={sectorColors.get(name)}
                  opacity={activeGroups.has(name) ? 1 : 0.22}
                >
                  <path d={band} pointerEvents="none" fill="none" stroke="currentColor" strokeOpacity=".45" />
                  <g {...controls()} transform={`translate(${title.x},${title.y}) rotate(${tangent})`}>
                    <rect x="-54" y="-14" width="108" height="28" fill="transparent" />
                    <text className="ds-radial-hub-name" dy=".34em">
                      {name}
                    </text>
                  </g>
                  {limbs.map(({ label, joint, hit, segment }) => {
                    const lines = labelLines(label, 14)
                    return (
                      <g
                        key={label}
                        className="ds-radial-branch"
                        {...controls(label)}
                        opacity={group === name && branch && branch.label !== label ? 0.38 : 1}
                      >
                        <path
                          d={segment}
                          className="ds-radial-segment"
                          pointerEvents="none"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth={6}
                          strokeOpacity=".92"
                        />
                        <path
                          className="ds-radial-branch-hit"
                          d={hit}
                          fill="none"
                          stroke="transparent"
                          strokeWidth={24}
                        />
                        <motion.text
                          className="ds-radial-branch-name"
                          style={{ opacity: camera.detailOpacity, pointerEvents: camera.detailPointer }}
                          textAnchor={joint.x < 0 ? 'end' : 'start'}
                          transform={`translate(${joint.x},${joint.y}) rotate(${rotation(joint.angle)})`}
                        >
                          {lines.map((line, i) => (
                            <tspan
                              key={i}
                              x="0"
                              y={(i - (lines.length - 1) / 2) * 13}
                              dy=".34em"
                              textLength={line.length >= 10 ? 70 : undefined}
                              lengthAdjust="spacingAndGlyphs"
                            >
                              {line}
                            </tspan>
                          ))}
                        </motion.text>
                      </g>
                    )
                  })}
                </g>
              )
            })}
          </g>
        )}
      </motion.svg>
      <div className="ds-radial-controls line">
        <Switcher
          fit
          label="Map layout"
          onReselect={() => {
            if (flat) reset()
          }}
          options={['Ring', 'Free'] as const}
          value={layout}
          icon={(v) => (v === 'Ring' ? <CircleDotDashed /> : <Waypoints />)}
          onChange={(v) => {
            focus(undefined)
            if (!selected && flat) onSelect()
            setLayout(v)
          }}
        />
        {flat ? (
          <Button key={selected} autoFocus variant="quiet" onClick={reset}>
            <ArrowLeft /> Back to ring
          </Button>
        ) : (
          <>
            <Tooltip
              variant="quiet"
              hint="Zoom out"
              aria-label="Zoom out"
              onClick={() => camera.zoom(1 / 1.35)}
            >
              <Minus />
            </Tooltip>
            <Tooltip variant="quiet" hint="Zoom in" aria-label="Zoom in" onClick={() => camera.zoom(1.35)}>
              <Plus />
            </Tooltip>
            <Tooltip variant="quiet" hint="Fit map" aria-label="Fit map" onClick={reset}>
              <Maximize />
            </Tooltip>
          </>
        )}
      </div>
    </motion.div>
  )
})
