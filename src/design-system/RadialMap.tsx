import {
  memo,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { AnimatePresence, motion, useIsPresent, type MotionValue } from 'motion/react'
import { ArrowLeft, GitFork, Maximize, Minus, Plus, Undo2, type LucideIcon } from 'lucide-react'
import { Button, LayoutIcon, Switcher, Tooltip } from './primitives'
import { Layer } from './primitives/Layer'
import { useControlMotion } from './motion'
import { flowLines, labelLines, placeNetwork, ringLabels } from './mapLabels'
import { useMapCamera, useMapViewport } from './useMapCamera'
import { useNodeMenu, type NodeAction } from './useNodeMenu'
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
import { focusFlow, mapFlow, type FlowFocus } from './mapFlow'
import { useMapTransfers, type Transfers } from './useMapTransfers'
import './radial-map.css'

type Node = MapNode & {
  icon?: LucideIcon
  color: string
  sectorColor?: string
  shortGroup?: string
  unread?: boolean
  activity?: 'working' | 'approval'
}
type Hint = { id: string; current: SVGElement }
export type DetailLayout = 'Sankey' | 'Ring' | 'Free'
type Props = {
  /** Inspect connections without zooming away from the surrounding graph. */
  keepOverview?: boolean
  /** A nested neighborhood. Keep the selected node at the hub as its neighbors change. */
  detailDepth?: number
  /** Offer a directional Sankey for a focused neighborhood. */
  detailSankey?: boolean | { incoming: string; outgoing: string }
  flowKind?: (id: string) => { label: string; icon: LucideIcon } | undefined
  detailLayout?: DetailLayout
  onDetailLayoutChange?: (layout: DetailLayout) => void
  freeLayoutLabel?: string
  cornerPreview?: HTMLElement | null
  onInspect?: (id: string) => void
  linkAction?: (link: MapLink, index: number) => { label: string; activate: () => void }
  overviewSankey?: FlowFocus
  linkAccent?: { links: ReadonlySet<MapLink>; color: string }
  nodes: Node[]
  links: MapLink[]
  emphasis?: {
    ids: ReadonlySet<string>
    links: ReadonlySet<MapLink>
    colors?: ReadonlyMap<string, string>
    descriptions?: ReadonlyMap<string, string>
    labels?: ReadonlyMap<string, string>
  }
  transfers?: Transfers
  ambient?: boolean
  attention?: ReadonlyMap<string, string>
  preview?: MotionValue<readonly string[]>
  flow?: FlowFocus
  onBranchSelect?: (group: string, label: string) => void
  selected?: string
  onSelect?: (id?: string) => void
  onPreviousNode?: () => void
  onFocusNode?: (id?: string) => void
  groupActions?: (group: string, label?: string) => NodeAction[]
  canvasActions?: NodeAction[]
  nodeActions?: (id: string) => NodeAction[]
  onHighlight?: (id?: string) => void
  highlightedVisit?: string
  renderHint?: (id: string) => ReactNode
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

// Prefer the midpoint, then slide along the highlighted curve to clear other captions and names.
function placeEdgeLabels(layer: SVGGElement, projection: ReturnType<typeof mapFlow>) {
  const { unit, positions } = projection
  const names = Array.from(layer.querySelectorAll<SVGTextElement>('.ds-flow-record'), (text) => {
    const block = positions.get(text.parentElement!.getAttribute('data-node')!)!
    const box = text.getBBox()
    return { text, x: block.x + box.x, y: block.y + box.y + box.height / 2, width: box.width }
  }).filter(({ width }) => width > 0)
  const occupied: MapPoint[] = []
  function collisions({ x, y, width }: (typeof names)[number], points: MapPoint[], dy = 0) {
    return points.filter(
      (p) => p.x >= x - 5 * unit && p.x <= x + width + 5 * unit && Math.abs(p.y - y - dy * unit) < 13 * unit,
    ).length
  }
  const offsets = new Map<SVGTextPathElement, number>()
  for (const text of layer.querySelectorAll<SVGTextPathElement>('[data-flow-hover] textPath')) {
    const path = document.getElementById(text.href.baseVal.slice(1))
    if (!(path instanceof SVGPathElement)) continue
    const length = path.getTotalLength()
    const half = text.getComputedTextLength() / 2
    let best
    for (const offset of [0.5, 0.38, 0.62, 0.26, 0.74, 0.16, 0.84, 0.32, 0.68]) {
      const center = offset * length
      if (Math.min(center, length - center) < half + 5 * unit) continue
      const points: MapPoint[] = []
      for (let d = -half; d <= half; d += 8 * unit) points.push(path.getPointAtLength(center + d))
      if (points.some((p) => occupied.some((q) => Math.hypot(p.x - q.x, p.y - q.y) < 14 * unit))) continue
      const score = names.reduce((sum, name) => sum + collisions(name, points), 0)
      if (!best || score < best.score) best = { offset, points, score }
      if (!score) break
    }
    offsets.set(text, best?.offset ?? 0)
    if (!best) continue
    occupied.push(...best.points)
  }
  for (const [text, offset] of offsets) {
    text.style.visibility = offset ? '' : 'hidden'
    if (offset) text.setAttribute('startOffset', `${offset * 100}%`)
  }
  const moved: SVGTextElement[] = []
  for (const name of names) {
    if (!collisions(name, occupied)) continue
    const dy = [-15, 15, -29, 29]
      .filter(
        (shift) =>
          !names.some(
            (other) =>
              other !== name && other.x === name.x && Math.abs(other.y - name.y - shift * unit) < 14 * unit,
          ),
      )
      .sort((a, b) => collisions(name, occupied, a) - collisions(name, occupied, b))[0]
    if (!dy) continue
    name.y += dy * unit
    name.text.setAttribute('dy', `${dy / 11 + 0.34}em`)
    moved.push(name.text)
  }
  return () => {
    for (const text of moved) text.setAttribute('dy', '.34em')
  }
}

// Keep pointer updates local so the camera and animated node children stay untouched.
function NodeLayer({
  children,
  focusId,
  headingKey,
  menuId,
  emphasis,
  preview,
  projection,
  positions,
  links,
  linkAction,
  size,
  curve,
  highlightWidth,
  strokes,
  onHighlight,
  onHint,
}: {
  children: ReactNode
  focusId?: string
  headingKey?: string
  menuId?: string
  emphasis?: Props['emphasis']
  preview?: Props['preview']
  projection?: ReturnType<typeof mapFlow>
  positions: ReadonlyMap<string, MapPoint>
  links: MapLink[]
  linkAction?: Props['linkAction']
  size: number
  curve: typeof chord
  highlightWidth: number
  strokes: Map<string, Map<string, string>>
  onHighlight: Props['onHighlight']
  onHint?: (hint?: Hint) => void
}) {
  const layer = useRef<SVGGElement>(null)
  const captionId = useId()
  const [hovered, highlight] = useState<string | number>()
  const target = menuId ?? (typeof hovered === 'string' ? hovered : undefined)
  const active = target && positions.has(target) ? target : undefined
  const line = !menuId && typeof hovered === 'number' ? projection?.edges.get(hovered) : undefined
  const [external, setExternal] = useState<readonly string[]>([])
  const edge = !menuId && typeof hovered === 'number' ? links[hovered] : undefined
  const peer = focusId && edge ? (edge.from === focusId ? edge.to : edge.from) : active
  const previewId = external[0] ?? active
  const paired =
    focusId && previewId && previewId !== focusId && positions.has(previewId) ? previewId : undefined
  const extra = active ? projection?.hoverCaptions.get(active) : undefined
  // Flow keeps parallel lanes; ring and free use the existing bidirectional stroke keys.
  const flow = !!projection
  const lanes = useMemo(() => {
    if (!flow) return
    const index = new Map<string, number[]>()
    function add(id: string, i: number) {
      const list = index.get(id)
      if (list) list.push(i)
      else index.set(id, [i])
    }
    links.forEach(({ from, to }, i) => {
      add(from, i)
      if (to !== from) add(to, i)
    })
    return index
  }, [links, flow])
  const emphasized = useMemo(() => {
    if (!emphasis?.colors) return
    const adjacent = new Map<string, Set<string>>()
    function add(id: string, other: string) {
      if (!adjacent.has(id)) adjacent.set(id, new Set())
      adjacent.get(id)!.add(other)
    }
    for (const { from, to } of emphasis.links) {
      add(from, to)
      add(to, from)
    }
    return adjacent
  }, [emphasis])
  // Keep line hover local to the two endpoints, outside the camera and selection state.
  useLayoutEffect(() => {
    if (!layer.current || (!projection && !linkAction)) return
    const pair = edge ?? (paired && focusId ? { from: focusId, to: paired } : undefined)
    if (!pair) return
    const { from, to } = pair
    const endpoints = layer.current.querySelectorAll(
      [from, to]
        .map((id) => `[data-node="${CSS.escape(id)}"], [data-ring-label="${CSS.escape(id)}"]`)
        .join(','),
    )
    endpoints.forEach((node) => node.setAttribute('data-edge-endpoint', ''))
    // A dense column can omit the endpoint's name. Make room for it until hover ends.
    const obscured: Element[] = []
    if (projection)
      for (const id of [from, to]) {
        const block = projection.positions.get(id)!
        if (block.label) continue
        for (const other of projection.columns[block.level]) {
          if (!other.label || Math.abs(other.y - block.y) >= 15 * projection.unit) continue
          if (other.id !== from && other.id !== to)
            obscured.push(
              ...layer.current.querySelectorAll(
                `[data-node="${CSS.escape(other.id)}"] :is(.ds-flow-record, .ds-flow-kind)`,
              ),
            )
        }
      }
    obscured.forEach((name) => name.setAttribute('display', 'none'))
    return () => {
      endpoints.forEach((node) => node.removeAttribute('data-edge-endpoint'))
      obscured.forEach((name) => name.removeAttribute('display'))
    }
  }, [edge, paired, focusId, projection, linkAction])
  useLayoutEffect(() => {
    if (layer.current && projection && (extra || (line && !line.short))) {
      return placeEdgeLabels(layer.current, projection)
    }
  }, [projection, extra, line])
  useEffect(() => {
    setExternal(preview?.get() ?? [])
    return preview?.on('change', setExternal)
  }, [preview])
  const { reduced } = useControlMotion()
  useEffect(() => {
    onHighlight?.(peer)
  }, [peer, onHighlight])
  useEffect(() => () => onHighlight?.(undefined), [onHighlight])
  // Highlight immediately and wait for a deliberate pause before opening a hint.
  useEffect(() => {
    if (!onHint || !active || external.length) return
    const delay = window.setTimeout(() => {
      const current = layer.current?.querySelector<SVGElement>(
        `[data-node="${CSS.escape(active)}"] .ds-radial-hit`,
      )
      if (current) onHint({ id: active, current })
    }, 230)
    return () => {
      window.clearTimeout(delay)
      onHint(undefined)
    }
  }, [active, external, onHint])
  function edgeCaption(index: number, path: string, label: string) {
    const id = `${captionId}-${index}`
    return (
      <g key={id}>
        <defs>
          <path id={id} d={path} />
        </defs>
        <text className="ds-flow-relation" dy=".34em" textAnchor="middle">
          <textPath href={`#${id}`} startOffset="50%">
            {label}
          </textPath>
        </text>
      </g>
    )
  }
  function drawHighlight(active: string) {
    const origin = positions.get(active)
    if (!origin) return null
    const block = projection?.positions.get(active)
    const adjacent = emphasis?.colors?.has(active)
      ? emphasized?.get(active)
      : links.length
        ? strokes.get(active)?.keys()
        : undefined
    const shapes = (
      <>
        {projection
          ? lanes?.get(active)?.map((index) => {
              const { from, to } = links[index]
              return (
                <path
                  key={index}
                  d={projection.lanes[index].d}
                  stroke={strokes.get(from)?.get(to)}
                  strokeWidth={projection.lanes[index].width}
                />
              )
            })
          : [...(adjacent ?? [])].map((id) => {
              if (id === active) return null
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
        {projection && !projection.directed && block && !!external.length && (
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
  function nearestLane(event: React.MouseEvent<SVGElement>) {
    const matrix = layer.current?.getScreenCTM()
    if (!projection || !matrix) return
    const p = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse())
    return projection.edgeAt(p.x, p.y, 5 / matrix.a)
  }
  return (
    <g
      ref={layer}
      onPointerMove={(event) => {
        if (menuId || event.pointerType === 'touch' || event.buttons) return
        const target = (event.target as Element).closest('[data-node], [data-ring-label]')
        const id = target?.getAttribute('data-node') ?? target?.getAttribute('data-ring-label')
        if (id) {
          if (id !== active) highlight(id)
        } else if (projection) {
          const index = nearestLane(event)
          if (index !== hovered) highlight(index)
        } else if (linkAction) {
          const index = (event.target as Element).getAttribute('data-map-link')
          highlight(index === null ? undefined : Number(index))
        }
      }}
      onPointerLeave={() => highlight(undefined)}
      onPointerDown={() => highlight(undefined)}
      onFocus={(event) => {
        if (!event.target.matches(':focus-visible')) return
        const index = event.target.getAttribute('data-map-link')
        highlight(index === null ? (event.target.getAttribute('data-node') ?? undefined) : Number(index))
      }}
      onBlur={() => highlight(undefined)}
      onKeyDown={(event) => {
        if (['Escape', 'Enter', ' '].includes(event.key)) highlight(undefined)
      }}
    >
      {projection && (
        <rect
          aria-hidden="true"
          fill="transparent"
          x={-projection.width / 2}
          y={-projection.height / 2}
          width={projection.width}
          height={projection.height}
        />
      )}
      {linkAction && (
        <g fill="none" stroke="transparent" pointerEvents="stroke">
          {projection && (
            <defs>
              <marker
                id={captionId + '-arrow'}
                orient="auto"
                markerUnits="userSpaceOnUse"
                markerWidth={9 * projection.unit}
                markerHeight={10 * projection.unit}
                viewBox="0 0 9 10"
                refX="17"
                refY="5"
                overflow="visible"
              >
                <path d="M1 1L6 5L1 9" stroke="var(--text)" strokeWidth={1.7} pointerEvents="none" />
              </marker>
            </defs>
          )}
          {links.map((link, index) => {
            const action = linkAction(link, index)
            const lane = projection?.lanes[index]
            const d = lane?.d ?? curve(positions.get(link.from)!, positions.get(link.to)!)
            return (
              <path
                key={index}
                data-map-link={index}
                role="button"
                tabIndex={0}
                aria-label={action.label}
                d={d}
                strokeWidth={lane && projection ? Math.max(lane.width, 10 * projection.unit) : 16}
                vectorEffect={lane ? undefined : 'non-scaling-stroke'}
                markerEnd={lane ? 'url(#' + captionId + '-arrow)' : undefined}
                onClick={(e) => {
                  e.stopPropagation()
                  const closest = e.detail ? nearestLane(e) : undefined
                  if (closest === undefined) action.activate()
                  else linkAction(links[closest], closest).activate()
                }}
                onKeyDown={(e) => {
                  if (e.key !== 'Enter' && e.key !== ' ') return
                  e.preventDefault()
                  action.activate()
                }}
              >
                {!lane && <title>{action.label}</title>}
              </path>
            )
          })}
        </g>
      )}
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
        {!projection && edge && linkAction && (
          <path
            data-highlight-edge={hovered}
            d={curve(positions.get(edge.from)!, positions.get(edge.to)!)}
            stroke={strokes.get(edge.from)?.get(edge.to)}
            strokeWidth={highlightWidth * 1.5}
          />
        )}
        {projection && line && (
          <path
            data-highlight-edge={line.index}
            d={projection.lanes[line.index].d}
            stroke={strokes.get(links[line.index].from)?.get(links[line.index].to)}
            strokeWidth={Math.max(projection.lanes[line.index].width, 2.5 * projection.unit)}
          />
        )}
      </g>
      {projection && (
        <g
          key={headingKey}
          className="ds-flow-headings"
          pointerEvents="none"
          aria-hidden="true"
          fontSize={projection.unit * 11}
        >
          {projection.compactTitle && (
            <text
              x={0}
              y={projection.headerY + 24 * projection.unit}
              textAnchor="middle"
              fill="var(--text)"
              fontSize={12 * projection.unit}
            >
              {projection.compactTitle.length > 36
                ? projection.compactTitle.slice(0, 35) + '…'
                : projection.compactTitle}
            </text>
          )}
          {projection.headers.map(({ x, label }, i) => (
            <text
              key={i}
              x={x}
              y={projection.headerY}
              textAnchor={
                (projection.directed || projection.compactTitle) && i > 0 && i < projection.headers.length - 1
                  ? 'middle'
                  : projection.compact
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
          {projection.captions.map(({ x, y, label, edges }) => {
            if (line && edges.some(({ index }) => index === line.index)) return null
            const edge =
              active &&
              edges.find(({ index }) => {
                const { from, to } = links[index]
                return active === from || active === to
              })
            if (edge) return edgeCaption(edge.index, edge.path, label)
            return (
              <text key={label} className="ds-flow-relation" x={x} y={y} dy=".34em" textAnchor="middle">
                {label}
              </text>
            )
          })}
          {extra && (
            <g data-flow-hover="">{extra.map(({ index, path, label }) => edgeCaption(index, path, label))}</g>
          )}
        </g>
      )}
      {children}
      {projection && line && (
        <g data-flow-hover="" pointerEvents="none" aria-hidden="true" fontSize={projection.unit * 11}>
          {line.short ? (
            <text className="ds-flow-relation" x={line.x} y={line.y} dy=".34em" textAnchor="middle">
              {line.label}
            </text>
          ) : (
            edgeCaption(line.index, line.path, line.label)
          )}
        </g>
      )}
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
  choose,
}: {
  choose?: (id: string) => void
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
          <text
            key={id}
            data-name={id}
            x={x}
            y={y + 22}
            pointerEvents={choose ? 'auto' : undefined}
            cursor={choose ? 'pointer' : undefined}
            onClick={
              choose
                ? (event) => {
                    event.stopPropagation()
                    choose(id)
                  }
                : undefined
            }
          >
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
  keepOverview = false,
  detailDepth,
  detailSankey,
  flowKind,
  detailLayout,
  onDetailLayoutChange,
  freeLayoutLabel = 'Free',
  cornerPreview,
  onInspect,
  linkAction,
  overviewSankey,
  linkAccent,
  nodes,
  links,
  ambient,
  transfers,
  attention,
  preview,
  emphasis,
  flow: suppliedFlow,
  onBranchSelect,
  selected,
  onSelect,
  onPreviousNode,
  onFocusNode = onSelect,
  nodeActions,
  groupActions,
  canvasActions,
  onHighlight,
  highlightedVisit,
  renderHint,
  label,
}: Props) {
  const [overviewLayout, setOverviewLayout] = useState<'Ring' | 'Free'>('Ring')
  const [localLayout, setLocalLayout] = useState<DetailLayout>('Sankey')
  const neighborhood = useMemo(
    () =>
      detailSankey && detailDepth && selected
        ? focusFlow(selected, nodes, links, detailSankey === true ? undefined : detailSankey)
        : overviewSankey,
    [detailSankey, detailDepth, selected, nodes, links, overviewSankey],
  )
  const layout = neighborhood ? (detailLayout ?? localLayout) : overviewLayout
  const flow = layout === 'Sankey' ? neighborhood : suppliedFlow
  const [focused, focus] = useState<{ name: string; branch?: string }>()
  const { reduced, reveal } = useControlMotion()
  const free = layout === 'Free'
  const flat = !free && !!flow
  const viewport = useMapViewport(selected ? cornerPreview : null)
  const travel = !reduced && !free && !flat ? transfers : undefined
  const pending = useMapTransfers(viewport.ref, nodes, links, travel)
  const record = selected ? nodes.find((n) => n.id === selected) : undefined
  const detail = detailDepth && record && (!flat || neighborhood) ? record.id : undefined
  const hubId = free || flat ? undefined : detail
  const ring = useMemo(() => {
    const result = radialLayout(
      hubId ? nodes.filter((n) => n.id !== hubId) : nodes,
      transfers?.stages,
      pending,
    )
    if (hubId) {
      result.positions.set(hubId, { x: 0, y: 0, angle: 0 })
      result.slots.set(hubId, 48)
    }
    return result
  }, [nodes, transfers?.stages, pending, hubId])
  const overview = usePositions(nodes, links, ring, free)
  const center = flat || keepOverview ? undefined : record?.id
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
  const [hoveredVisit, hoverVisit] = useState<string>()
  const highlightVisit = useCallback(
    (id?: string) => {
      hoverVisit(id)
      onHighlight?.(id)
    },
    [onHighlight],
  )
  const tracks = useMemo(() => transfers && new Map(nodes.map((n) => [n.id, n.track])), [nodes, transfers])
  const trace = flat ? record?.track : tracks?.get(hoveredVisit ?? highlightedVisit ?? center ?? '')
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
    flat ? (selected ?? flow.title) : undefined,
    detail ? detailDepth : 0,
  )
  const hintId = useId()
  const [hint, setHint] = useState<Hint>()
  const dismiss = useCallback(() => setHint(undefined), [])
  useEffect(() => {
    if (!hint) return
    const stop = camera.viewBox.on('change', dismiss)
    function escape(event: KeyboardEvent) {
      if (event.key === 'Escape') dismiss()
    }
    document.addEventListener('keydown', escape)
    return () => {
      stop()
      document.removeEventListener('keydown', escape)
    }
  }, [hint, camera.viewBox, dismiss])
  const projection = useMemo(
    () =>
      flat
        ? mapFlow(nodes, links, flow, viewport.availableWidth, viewport.availableHeight, camera.unit)
        : undefined,
    [flat, nodes, links, flow, viewport.availableWidth, viewport.availableHeight, camera.unit],
  )
  const positions = projection?.positions ?? overview
  const FocusIcon =
    projection?.directed && !flow?.cascade && projection.headers.length === 3 && selected
      ? flowKind?.(selected)?.icon
      : undefined
  const names = useMemo(
    () =>
      !free && !flat && emphasis?.labels
        ? ringLabels(positions, emphasis.labels, viewport.width, camera.unit)
        : [],
    [free, flat, positions, emphasis?.labels, viewport.width, camera.unit],
  )
  const curve = free ? freeCurve : chord
  const thinTransfers = transfers && !transfers.progressRing
  const linkWidth = free ? 1 : thinTransfers ? 2.65 : 4
  const highlightWidth = free ? 1.65 : 4.8
  const mapId = useId()
  const { background, gradients, strokes, routes, selectedPaths } = useMemo(() => {
    const colors = new Map(nodes.map((n) => [n.id, emphasis?.colors?.get(n.id) ?? n.sectorColor ?? n.color]))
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
      const accent = linkAccent?.links.has(links[i]) ? linkAccent.color : undefined
      let stroke = accent ?? start
      // Anchor each end to its sector even when highlighting the link in reverse.
      if (!accent && start !== end) {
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
      const traced =
        emphasis?.links.has(links[i]) || (!!trace && tracks?.get(from) === trace && tracks.get(to) === trace)
      const unrelated = emphasis ? !traced : members && !members.has(from) && !members.has(to)
      const lane = projection?.lanes[i]
      const d = lane?.d ?? curve(a, b)
      if (!center && !unrelated) routes.push(d)
      return (
        <path
          key={transfers ? JSON.stringify([from, to]) : i}
          data-destination={travel ? to : undefined}
          pathLength={travel ? 1 : undefined}
          d={d}
          stroke={stroke}
          data-traced={traced || undefined}
          data-lane={lane ? true : undefined}
          data-direct={lane?.direct || undefined}
          strokeWidth={
            projection?.directed && lane
              ? lane.width
              : traced && trace
                ? (lane?.width ?? 3.6)
                : traced
                  ? highlightWidth * (emphasis?.colors ? 1.25 : 1.5)
                  : (lane?.width ?? linkWidth)
          }
          strokeOpacity={
            projection?.directed
              ? 0.48
              : traced || accent
                ? 1
                : lane
                  ? lane.direct
                    ? 0.62
                    : lane.loop
                      ? 0.18
                      : 0.37
                  : undefined
          }
          opacity={trace && !traced ? 0.22 : unrelated ? (emphasis?.colors ? 0.09 : 0.12) : 1}
        />
      )
    })
    if (center && !tracks?.get(center)) {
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
    travel,
    tracks,
    trace,
    linkAccent,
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
    const count = emphasis?.colors
      ? Math.min(6, routes.length)
      : Math.min(center || group ? 3 : 6, Math.ceil(routes.length / 3))
    return Array.from({ length: count }, (_, i) =>
      routes.slice((i * routes.length) / count, ((i + 1) * routes.length) / count),
    )
  }, [ambient, reduced, routes, center, group, flat, emphasis?.colors])
  const sectors = new Map(nodes.map((n) => [n.group, n]))
  function reset() {
    focus(undefined)
    onSelect?.()
    camera.reset()
  }
  const [cursor, setCursor] = useState<string>()
  const returning = useRef(false)
  useLayoutEffect(() => {
    if (!returning.current) return
    returning.current = false
    setCursor(selected)
    camera.ref.current
      ?.querySelector<SVGGElement>('.ds-radial-point[aria-pressed="true"]')
      ?.focus({ preventScroll: true })
  }, [selected, camera.ref])
  const compactControls = !!onPreviousNode && viewport.availableWidth < (neighborhood ? 480 : 440)
  function choose(id: string, select = onSelect) {
    setCursor(id)
    if (detail === id) {
      camera.zoomOn(positions.get(id)!)
      return
    }
    if (onInspect) {
      if (detailDepth !== undefined) focus(undefined)
      return onInspect(id)
    }
    focus(undefined)
    select?.(selected === id ? undefined : id)
  }
  function toggleGroup(name: string, label?: string) {
    if (detailDepth !== undefined && !label) {
      const sectorNodes = nodes.filter((node) => node.group === name && node.id !== hubId)
      if (sectorNodes.length === 1) {
        choose(sectorNodes[0].id)
        return
      }
    }
    if (label && onBranchSelect) {
      focus(undefined)
      onBranchSelect(name, label)
      return
    }
    if (!detail) onSelect?.()
    focus(group === name && branch?.label === label ? undefined : { name, branch: label })
  }
  const context = useNodeMenu(
    nodes,
    selected,
    onFocusNode && ((id) => choose(id, onFocusNode)),
    nodeActions,
    free || flat ? undefined : { focus: toggleGroup, actions: groupActions },
    canvasActions,
  )
  const navigable = members ? nodes.filter((n) => members.has(n.id)) : nodes
  const activeGroups = new Set(navigable.map((n) => n.group))
  const stop = cursor && navigable.some((n) => n.id === cursor) ? cursor : (center ?? navigable[0]?.id)
  return (
    <motion.div
      {...reveal}
      className="ds-radial"
      data-ring={!free || undefined}
      data-detail-depth={detail ? detailDepth : undefined}
      data-progress-ring={(!!transfers?.progressRing && !free && !flat) || undefined}
      data-paused={transfers?.paused || undefined}
      data-tinted={!!emphasis?.colors || undefined}
      data-flat={flat || undefined}
      data-sankey={projection?.directed || undefined}
      onKeyDown={(e) => {
        if (e.key === 'Escape') reset()
        if (e.ctrlKey || e.metaKey || e.altKey) return
        if (e.key === '+' || e.key === '=') camera.zoom(1.35)
        if (e.key === '-') camera.zoom(1 / 1.35)
      }}
    >
      <motion.svg
        className="ds-radial-canvas"
        role="group"
        tabIndex={canvasActions?.length ? -1 : undefined}
        aria-label={label}
        ref={camera.ref}
        viewBox={camera.viewBox}
        {...camera.handlers}
        {...context.handlers}
        onClick={() => {
          if (center || group) reset()
        }}
      >
        <defs>{gradients}</defs>
        <g className="ds-radial-background" pointerEvents="none">
          <g
            className="ds-radial-links"
            fill="none"
            strokeOpacity={projection?.directed ? 1 : free ? 0.38 : thinTransfers ? 0.245 : 0.28}
            strokeWidth={linkWidth}
            opacity={center && !trace ? 0.26 : 1}
          >
            {background}
          </g>
          {travel && (
            <g className="ds-radial-transfers" aria-hidden="true" fill="white">
              {nodes.map(({ id, track, sectorColor, color }, i) => {
                const gradient = mapId + '-signal-' + i
                return (
                  <g key={id} color={sectorColor ?? color} opacity={trace && track !== trace ? 0.18 : 1}>
                    <linearGradient id={gradient} gradientUnits="userSpaceOnUse">
                      <stop stopColor="currentColor" />
                      <stop offset="42%" stopColor="currentColor" />
                      <stop offset="78%" stopColor="white" />
                    </linearGradient>
                    <path data-transfer={id} fill={'url(#' + gradient + ')'} />
                  </g>
                )
              })}
            </g>
          )}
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
        {free && (
          <FreeNames
            choose={detailDepth !== undefined ? choose : undefined}
            positions={
              detailDepth !== undefined
                ? new Map(
                    nodes.map((n) => [n.id, { ...positions.get(n.id)!, lines: labelLines(n.label, 16) }]),
                  )
                : positions
            }
          />
        )}
        {FocusIcon && projection && (
          <FocusIcon
            aria-hidden="true"
            pointerEvents="none"
            color={record?.color}
            size={12 * camera.unit}
            x={-32 * camera.unit}
            y={projection.headerY - 10 * camera.unit}
          />
        )}
        <NodeLayer
          focusId={projection?.directed && !flow?.cascade ? selected : undefined}
          headingKey={selected ?? flow?.title}
          menuId={context.id}
          emphasis={emphasis}
          preview={preview}
          onHighlight={transfers ? highlightVisit : onHighlight}
          onHint={renderHint && (!flat || !!flow?.stages) && !context.id ? setHint : undefined}
          projection={projection}
          highlightWidth={highlightWidth}
          strokes={strokes}
          curve={curve}
          positions={positions}
          links={transfers && nodes[0]?.track ? [] : links}
          linkAction={overviewSankey && !flat ? undefined : linkAction}
          size={free ? 28 : ring.spacing}
        >
          {nodes.map((node, index) => {
            const { id, label, color } = node
            const Icon = projection ? undefined : node.icon
            const tint = emphasis?.colors?.get(id)
            const description = emphasis?.descriptions?.get(id)
            const alert = attention?.get(id)
            const radius = node.unread ? 10 : 9
            const breathing =
              node.activity === 'working' ? { animationDelay: -(index % 8) * 0.3 + 's' } : undefined
            const p = positions.get(id)!
            const main = id === (keepOverview ? selected : center)
            // Keep the stretching bars vertical throughout the morph. The outer
            // rotation still aligns the larger hit area with each ring segment.
            const angle = projection || id === hubId ? 0 : rotation(p.angle)
            const neighbor = trace ? node.track === trace : neighbors.has(id)
            const block = projection?.positions.get(id)
            const room = free ? 42 : (block?.room ?? ring.slots.get(id)!)
            const size =
              id === hubId
                ? 32
                : free
                  ? 28
                  : tint
                    ? Math.max(15, Math.min(19, room * 1.1))
                    : Math.min(16, room)
            const scale = block ? `${(6 * camera.unit) / 18}, ${block.size / 18}` : String(size / 24)
            const first = block?.level === 0
            const endpointOnly = block && !block.label
            const labelLeft =
              endpointOnly && projection?.compact ? block.level === projection.headers.length - 1 : first
            const middle =
              projection?.directed &&
              (flow?.cascade
                ? !first && block?.level !== projection.headers.length - 1
                : main && projection.headers.length === 3)
            const kind = projection?.directed ? flowKind?.(id) : undefined
            const KindIcon = flow?.cascade && viewport.availableWidth < 520 ? undefined : kind?.icon
            const iconSpace = KindIcon && !middle ? 15 : 0
            const budget = projection?.directed
              ? middle
                ? projection.gap * (flow?.cascade ? 0.92 : 1.76)
                : projection.left - 17 - iconSpace
              : projection
                ? first && !projection.compact
                  ? projection.left - 16
                  : block?.level === projection.headers.length - 1 && !projection.compact
                    ? Math.min(152, viewport.availableWidth * 0.146) - 18
                    : projection.gap - 23
                : 0
            const chars = Math.max(
              3,
              Math.floor(budget / (projection?.directed ? 6.5 : flow?.stages && first ? 7.4 : 6)),
            )
            const name = node.flowLabel ?? label
            const lines =
              block && name
                ? projection?.directed && block.label && room > 34 * camera.unit
                  ? flow?.cascade && middle && (room - block.size < 38 * camera.unit || chars < 12)
                    ? [name]
                    : flowLines(name, chars)
                  : block.label && first && room > 34 * camera.unit
                    ? labelLines(name, chars)
                    : [name]
                : []
            const caption =
              projection?.directed &&
              block?.label &&
              !middle &&
              !main &&
              flow?.relations.get(id) !== projection.headers[block.level]?.label &&
              chars >= 15 &&
              room > (lines.length * 16 + 19) * camera.unit
                ? flow?.relations.get(id)
                : undefined
            const pair = flow?.reciprocal?.get(id)
            const captions = !caption
              ? []
              : pair && room > (lines.length * 16 + 35) * camera.unit
                ? pair
                : [caption]
            const above =
              middle &&
              block &&
              (!flow?.cascade || room >= block.size + (lines.length * 16 + 4) * camera.unit) &&
              block.y - block.size / 2 - projection.headerY >
                (lines.length * 16 + (flow?.cascade ? 5 : 15)) * camera.unit
            const sideHit = projection?.directed && !middle
            const textX = middle ? 0 : (labelLeft ? -1 : 1) * (10 + iconSpace) * camera.unit
            const textAnchor = middle ? 'middle' : labelLeft ? 'end' : 'start'
            return (
              <g
                key={id}
                role="button"
                tabIndex={id === stop ? 0 : -1}
                aria-label={label}
                aria-haspopup="menu"
                aria-expanded={context.id === id}
                aria-keyshortcuts="Shift+F10"
                aria-describedby={hint?.id === id ? hintId : undefined}
                aria-pressed={id === selected}
                className="ds-radial-point"
                data-node={id}
                data-kind={kind?.label}
                data-track={node.track}
                data-unread={node.unread || undefined}
                data-activity={node.activity}
                data-on-track={(trace && neighbor) || undefined}
                data-highlighted-visit={highlightedVisit === id || undefined}
                data-tinted={!!tint || undefined}
                data-attention={!!alert || undefined}
                data-traced={emphasis?.ids.has(id) || undefined}
                data-marker={block ? true : undefined}
                data-stage={block?.level}
                data-unlinked={projection?.separate.has(id) || undefined}
                aria-description={
                  [
                    kind?.label,
                    description,
                    alert && 'Needs attention · ' + alert,
                    projection?.separate.has(id) ? 'Outside this network' : flow?.relations.get(id),
                  ]
                    .filter(Boolean)
                    .join('. ') || undefined
                }
                data-center={main || undefined}
                data-neighbor={neighbor || undefined}
                color={tint ?? (block ? (node.sectorColor ?? color) : color)}
                style={{
                  transform: `translate(${p.x}px, ${p.y}px) rotate(${angle}deg)`,
                  opacity: trace
                    ? neighbor
                      ? 1
                      : 0.36
                    : emphasis
                      ? emphasis.ids.has(id)
                        ? 1
                        : 0.3
                      : (members && !members.has(id)) || (center && !main && !neighbor)
                        ? 0.42
                        : 1,
                }}
                onClick={(e) => {
                  e.stopPropagation()
                  choose(id)
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    choose(id)
                    return
                  }
                  if (['ArrowRight', 'ArrowLeft', 'ArrowUp', 'ArrowDown'].includes(e.key)) {
                    e.preventDefault()
                    const points = camera.ref.current!.querySelectorAll<SVGGElement>('.ds-radial-point')
                    const available = travel
                      ? navigable.filter((n) => points[nodes.indexOf(n)].style.visibility !== 'hidden')
                      : navigable
                    const index = available.findIndex((n) => n.id === id)
                    const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : -1
                    let next = available[(index + available.length + step) % available.length]
                    if (projection && block) {
                      const columns = projection.columns.filter((column) => column.length)
                      const vertical = e.key === 'ArrowDown' || e.key === 'ArrowUp'
                      const col = columns[block.level]
                      const other = columns[(block.level + step + columns.length) % columns.length]
                      const dest = vertical
                        ? col[(col.indexOf(block) + step + col.length) % col.length]
                        : other.reduce((best, item) =>
                            Math.abs(item.y - block.y) < Math.abs(best.y - block.y) ? item : best,
                          )
                      camera.reveal(dest)
                      next = nodes.find((n) => n.id === dest.id)!
                    }
                    points[nodes.indexOf(next)].focus({ preventScroll: true })
                  }
                }}
                onFocus={(e) => {
                  if (e.currentTarget.matches(':focus-visible')) setCursor(id)
                }}
              >
                {description && !renderHint && <title>{label + ' · ' + description}</title>}
                {block && !(projection?.directed && renderHint) && (
                  <title>
                    {[
                      label,
                      kind?.label,
                      projection?.separate.has(id) ? 'No path to focus' : flow?.relations.get(id),
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </title>
                )}
                <rect
                  className="ds-radial-hit"
                  x={
                    sideHit
                      ? -(first ? projection.left : 12) * camera.unit
                      : projection
                        ? -Math.min(20, projection.gap / 3) * camera.unit
                        : -18
                  }
                  y={-room / 2}
                  width={
                    sideHit
                      ? (projection.left + 12) * camera.unit
                      : projection
                        ? Math.min(40, (projection.gap * 2) / 3) * camera.unit
                        : 36
                  }
                  height={room}
                  fill="transparent"
                />
                <g
                  pointerEvents="none"
                  style={{ transform: `rotate(${Icon ? 0 : -angle}deg) scale(${scale})` }}
                >
                  {travel && (
                    <circle
                      className="ds-radial-arrival"
                      fill="currentColor"
                      fillOpacity=".3"
                      stroke="currentColor"
                      strokeWidth="2"
                    />
                  )}
                  {tint && (
                    <circle
                      r={15}
                      stroke="currentColor"
                      strokeOpacity=".85"
                      strokeWidth="1.5"
                      fill="currentColor"
                      fillOpacity=".14"
                    />
                  )}
                  {breathing && (
                    <circle className="ds-radial-glow" r={18} fill="currentColor" style={breathing} />
                  )}
                  {alert && !block && (
                    <>
                      <circle
                        className="ds-radial-alert"
                        r={node.activity === 'approval' ? 14 : node.track ? 11 : 15}
                      />
                      {!reduced && (!node.track || node.activity === 'approval') && (
                        <circle
                          className="ds-radial-alert ds-radial-alert-pulse"
                          r={node.track ? 14 : 15}
                          style={{ animationDelay: -(index % 8) * 0.3 + 's' }}
                        />
                      )}
                    </>
                  )}
                  {main && !projection?.directed && (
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
                    <g className="ds-radial-core" style={breathing}>
                      <rect
                        className="ds-radial-dot"
                        x={-radius}
                        y={-radius}
                        width={radius * 2}
                        height={radius * 2}
                        rx={block ? 1.5 : radius}
                        fill="currentColor"
                        stroke="var(--canvas)"
                        vectorEffect="non-scaling-stroke"
                        strokeWidth={block ? 0.4 : 0.65}
                      />
                      {node.unread && (
                        <circle
                          className="ds-radial-unread"
                          r={5}
                          fill="#fff"
                          stroke="#101014"
                          strokeWidth={1.8}
                        />
                      )}
                    </g>
                  )}
                </g>
                {id === hubId &&
                  labelLines(label, 22).map((line, i) => (
                    <text
                      key={i}
                      className="ds-radial-focus-name"
                      aria-hidden="true"
                      textAnchor="middle"
                      y={43 + 22 * i}
                      textLength={line.length > 22 ? 220 : undefined}
                      lengthAdjust="spacingAndGlyphs"
                    >
                      {line}
                    </text>
                  ))}
                {KindIcon && block && !middle && (
                  <KindIcon
                    aria-hidden="true"
                    className="ds-flow-kind"
                    data-endpoint-only={endpointOnly || undefined}
                    size={12 * camera.unit}
                    x={(labelLeft ? -21 : 9) * camera.unit}
                    y={-(6 + captions.length * 8) * camera.unit}
                  />
                )}
                {lines.map((line, index) => (
                  <text
                    key={block!.level + '-' + index}
                    aria-hidden="true"
                    className="ds-flow-record"
                    data-endpoint-only={endpointOnly || undefined}
                    x={textX}
                    y={
                      above
                        ? -block!.size / 2 -
                          ((lines.length - index) * 16 - (flow?.cascade ? 5 : 0)) * camera.unit
                        : ((index - (lines.length - 1) / 2) * (projection?.directed ? 16 : 17) -
                            captions.length * 8) *
                          camera.unit
                    }
                    dy=".34em"
                    fontSize={(projection?.directed ? (main ? 13 : 12) : first ? 12 : 11) * camera.unit}
                    textAnchor={textAnchor}
                  >
                    {line.length > chars ? line.slice(0, chars - 1).trimEnd() + '…' : line}
                  </text>
                ))}
                {captions.map((text, i) => (
                  <text
                    key={i}
                    className="ds-flow-caption-label"
                    aria-hidden="true"
                    x={textX}
                    y={(lines.length - captions.length + 1 + 2 * i) * 8 * camera.unit}
                    dy=".34em"
                    fontSize={11 * camera.unit}
                    textAnchor={textAnchor}
                  >
                    {text.length > chars ? text.slice(0, chars - 1).trimEnd() + '…' : text}
                  </text>
                ))}
              </g>
            )
          })}
          {names.map(({ id, name, side, x, y, font, step, lines, leader, available }) => (
            <g
              key={id}
              className="ds-radial-label"
              aria-hidden="true"
              color={emphasis?.colors?.get(id)}
              data-ring-label={id}
              onClick={(event) => {
                event.stopPropagation()
                choose(id)
              }}
            >
              {!renderHint && <title>{name}</title>}
              <path d={leader} stroke="currentColor" strokeWidth={1.4} fill="none" />
              <text textAnchor={side < 0 ? 'end' : 'start'} fontSize={font}>
                {lines.map((line, i) => (
                  <tspan
                    key={i}
                    x={x}
                    y={y + (i - (lines.length - 1) / 2) * step}
                    dy=".34em"
                    textLength={line.length * font * 0.56 > available ? available : undefined}
                    lengthAdjust="spacingAndGlyphs"
                  >
                    {line}
                  </tspan>
                ))}
              </text>
            </g>
          ))}
        </NodeLayer>
        {!free && (
          <g className="ds-radial-names" aria-hidden={flat || undefined} textAnchor="middle">
            {ring.hubs.map(({ name, limbs, title, titleWidth, band, outer, count, visible, fraction }) => {
              const progress = transfers?.progressRing
              const sector = sectors.get(name)
              const caption = name.length * 10 > titleWidth ? (sector?.shortGroup ?? name) : name
              const hitWidth = Math.min(titleWidth, 108)
              // Follow the rim while keeping text upright on the lower half.
              const tangent = (((title.angle * 180) / Math.PI + 180) % 180) - 90
              const controls = (label?: string) => {
                const pressed = group === name && branch?.label === label
                const toggle = () => toggleGroup(name, label)
                return {
                  role: 'button',
                  tabIndex: flat ? -1 : 0,
                  'aria-label': 'Focus ' + (label ?? name),
                  'aria-pressed': pressed,
                  'aria-haspopup': !flat ? ('menu' as const) : undefined,
                  'data-ring-group': !flat ? name : undefined,
                  'data-ring-branch': !flat ? label : undefined,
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
                  color={
                    sector?.sectorColor ??
                    sector?.color ??
                    transfers?.stages.find((stage) => stage.name === name)?.color
                  }
                  opacity={activeGroups.has(name) ? 1 : 0.22}
                >
                  {!progress && (
                    <path
                      d={band}
                      pointerEvents="none"
                      fill="none"
                      stroke="currentColor"
                      strokeOpacity=".45"
                    />
                  )}
                  {outer && (progress || !count) && (
                    <path
                      d={outer}
                      pathLength={progress ? 1 : undefined}
                      strokeDasharray={progress ? `${fraction} 1` : undefined}
                      strokeDashoffset={progress ? (fraction - 1) / 2 : undefined}
                      strokeLinecap={progress && visible ? 'round' : 'butt'}
                      data-progress={progress ? name : undefined}
                      strokeOpacity=".92"
                      className="ds-radial-segment"
                      pointerEvents="none"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth={6}
                    />
                  )}
                  <g {...controls()} transform={`translate(${title.x},${title.y}) rotate(${tangent})`}>
                    <rect x={-hitWidth / 2} y="-14" width={hitWidth} height="28" fill="transparent" />
                    <text className="ds-radial-hub-name" dy=".34em">
                      {caption}
                    </text>
                  </g>
                  {!progress &&
                    limbs.map(({ label, joint, hit, segment }) => {
                      const title =
                        detail && label.length > 10 && !label.includes(' ')
                          ? label.replace(/([a-z])([A-Z])/g, '$1 $2')
                          : label
                      const lines = labelLines(title, detail ? 10 : 14)
                      const covered = names.some(
                        ({ side, y, height }) =>
                          side * joint.x >= 0 && Math.abs(y - joint.y * 1.1) < height / 2 + 29,
                      )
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
                          {!covered && (
                            <motion.text
                              key={detail ? 'detail' : 'overview'}
                              className="ds-radial-branch-name"
                              style={
                                detail
                                  ? { opacity: 1, pointerEvents: 'auto' }
                                  : { opacity: camera.detailOpacity, pointerEvents: camera.detailPointer }
                              }
                              textAnchor={joint.x < 0 ? 'end' : 'start'}
                              transform={`translate(${joint.x},${joint.y}) rotate(${rotation(joint.angle)})`}
                            >
                              {lines.map((line, i) => (
                                <tspan
                                  key={i}
                                  x="0"
                                  y={(i - (lines.length - 1) / 2) * (detail ? 20 : 13)}
                                  dy=".34em"
                                  textLength={line.length >= (detail ? 8 : 10) ? 70 : undefined}
                                  lengthAdjust="spacingAndGlyphs"
                                >
                                  {line}
                                </tspan>
                              ))}
                            </motion.text>
                          )}
                        </g>
                      )
                    })}
                </g>
              )
            })}
          </g>
        )}
      </motion.svg>
      {context.menu}
      {!context.id && hint && renderHint && (!flat || !!flow?.stages) && positions.has(hint.id) && (
        <Layer
          key={hint.id}
          id={hintId}
          label={label}
          anchor={hint}
          placement={
            !projection?.directed
              ? 'tooltip-outside'
              : projection.positions.get(hint.id)?.level === 0
                ? 'start'
                : projection.positions.get(hint.id)?.level === projection.headers.length - 1
                  ? 'end'
                  : 'tooltip'
          }
          tooltip="preview"
          className={'ds-panel ds-radial-hint' + (projection?.directed ? ' ds-flow-hint' : '')}
          close={dismiss}
        >
          {renderHint(hint.id)}
        </Layer>
      )}
      <div
        className="ds-radial-controls line"
        style={viewport.availableWidth < viewport.width ? { left: viewport.availableWidth / 2 } : undefined}
      >
        <Switcher
          fit={!compactControls}
          compact={compactControls}
          label="Map layout"
          optionLabel={(name) => (name === 'Free' ? freeLayoutLabel : name)}
          onReselect={() => {
            if (projection?.directed) camera.reset()
            else if (flat) reset()
          }}
          options={neighborhood ? (['Sankey', 'Ring', 'Free'] as const) : (['Ring', 'Free'] as const)}
          value={layout}
          icon={(name) => (name === 'Sankey' ? <GitFork /> : <LayoutIcon name={name} />)}
          onChange={(v) => {
            focus(undefined)
            if (flat && !selected) onSelect?.()
            if (neighborhood) (onDetailLayoutChange ?? setLocalLayout)(v)
            else if (v !== 'Sankey') setOverviewLayout(v)
          }}
        />
        {onPreviousNode && (
          <Tooltip
            variant="quiet"
            hint="Back to previous node"
            aria-label="Back to previous node"
            onClick={() => {
              returning.current = true
              onPreviousNode()
            }}
          >
            <Undo2 />
          </Tooltip>
        )}
        {flat && !neighborhood && (
          <Button key={selected} autoFocus variant="quiet" aria-label="Back to ring" onClick={reset}>
            <ArrowLeft /> {!compactControls && viewport.availableWidth >= 400 && 'Back to ring'}
          </Button>
        )}
        <Tooltip variant="quiet" hint="Zoom out" aria-label="Zoom out" onClick={() => camera.zoom(1 / 1.35)}>
          <Minus />
        </Tooltip>
        <Tooltip variant="quiet" hint="Zoom in" aria-label="Zoom in" onClick={() => camera.zoom(1.35)}>
          <Plus />
        </Tooltip>
        <Tooltip variant="quiet" hint="Fit map" aria-label="Fit map" onClick={flat ? camera.reset : reset}>
          <Maximize />
        </Tooltip>
      </div>
    </motion.div>
  )
})
