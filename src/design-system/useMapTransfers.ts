import { useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { animate, type AnimationPlaybackControls } from 'motion/react'
import type { MapLink, MapNode } from './radialLayout'

export type Transfers = {
  stages: readonly { name: string; color: string }[]
  paused?: boolean
  progressRing?: boolean
}

const clamp = (x: number) => Math.min(1, Math.max(0, x))
function smooth(x: number) {
  const t = clamp(x)
  return t * t * (3 - 2 * t)
}

// Read the moving portion of the rendered chord so the tapered ribbon
// stays attached even when another arrival spreads its endpoints apart.
function writer(link: SVGPathElement, ribbon: SVGPathElement) {
  const gradient = ribbon.parentElement!.querySelector('linearGradient')!
  link.style.strokeDasharray = '0 1'
  return (t: number) => {
    const u = clamp(t / 1.95),
      front = 0.62 * u + 0.38 * smooth(u)
    const v = clamp((t - 0.42) / 2.17),
      back = 0.16 * v + 0.84 * v * v
    link.style.strokeDasharray = front - 0.09 * (front - back) + ' 1'
    link.style.strokeOpacity = String(0.245 + 0.64 * (1 - smooth((t - 2.59) / 0.6)))
    const length = link.getTotalLength()
    const span = length * (front - back)
    if (span < 1) {
      ribbon.removeAttribute('d')
      return
    }
    const end = Math.max(12, Math.ceil(span / 5))
    const points = Array.from({ length: end + 1 }, (_, i) =>
      link.getPointAtLength(back * length + (span * i) / end),
    )
    const normals = points.map((_, i) => {
      const a = points[Math.max(0, i - 1)],
        b = points[Math.min(end, i + 1)]
      const dx = b.x - a.x,
        dy = b.y - a.y,
        r = Math.hypot(dx, dy) || 1
      return { x: -dy / r, y: dx / r }
    })
    gradient.setAttribute('x1', String(points[0].x))
    gradient.setAttribute('y1', String(points[0].y))
    gradient.setAttribute('x2', String(points[end].x))
    gradient.setAttribute('y2', String(points[end].y))
    let d = ''
    for (const side of [1, -1]) {
      for (let j = 0; j <= end; j++) {
        const i = side === 1 ? j : end - j,
          x = i / end
        const tail = 1 - smooth((t - 0.23) / 0.21) * (1 - smooth(x / 0.66))
        const head = 1 - (1 - smooth((t - 1.95) / 0.085)) * (1 - smooth((1 - x) / 0.2))
        const r = 2.65 * side * (tail * head) ** 0.54
        const p = points[i],
          normal = normals[i]
        d += (d ? 'L' : 'M') + (p.x + normal.x * r) + ',' + (p.y + normal.y * r)
      }
    }
    ribbon.setAttribute('d', d + 'Z')
  }
}

type Trip = { control: AnimationPlaybackControls; clear: () => void }
function arrive(
  node: SVGGElement,
  link: SVGPathElement | null,
  ribbon: SVGPathElement,
  paused: boolean,
  land: () => void,
  done: () => void,
): Trip {
  const dot = node.querySelector<SVGElement>('.ds-radial-core')!
  const pulse = node.querySelector<SVGCircleElement>('.ds-radial-arrival')!
  const draw = link && writer(link, ribbon)
  const landing = link ? 1.95 : 0
  node.style.visibility = 'hidden'
  node.dataset.arriving = 'true'
  function clear() {
    node.style.visibility = ''
    delete node.dataset.arriving
    dot.style.scale = ''
    pulse.removeAttribute('r')
    ribbon.removeAttribute('d')
    if (link) {
      link.style.strokeDasharray = ''
      link.style.strokeOpacity = ''
    }
  }
  let drawnAt: number | undefined
  const control = animate(0, landing + 1.24, {
    autoplay: !paused,
    duration: landing + 1.24,
    ease: 'linear',
    onUpdate(t) {
      // Motion can repeat a paused frame while the surrounding ring settles.
      // Keep the ribbon frozen instead of resampling the moving chord.
      if (t === drawnAt) return
      drawnAt = t
      draw?.(t)
      const elapsed = t - landing
      if (elapsed < 0) return
      if (node.style.visibility === 'hidden') {
        node.style.visibility = ''
        land()
      }
      const impact = Math.sin(Math.PI * clamp(elapsed / 0.92))
      dot.style.scale = String((1 - (1 - clamp(elapsed / 0.61)) ** 1.75) * (1 + 0.14 * impact))
      const p = clamp((elapsed - 0.11) / 1.12)
      pulse.setAttribute('r', String(8 + 30 * (1 - (1 - p) ** 2)))
      pulse.style.opacity = String(smooth((elapsed - 0.11) / 0.135) * (1 - p) ** 1.6)
    },
    onComplete() {
      clear()
      done()
    },
  })
  return { control, clear }
}

export function useMapTransfers(
  svg: RefObject<SVGSVGElement | null>,
  nodes: MapNode[],
  links: MapLink[],
  transfers?: Transfers,
) {
  const previous = useRef<Set<string> | null>(null)
  const active = useRef(new Map<string, Trip>())
  const [pending, setPending] = useState<ReadonlySet<string>>(new Set())
  function landed(id: string) {
    setPending((ids) => {
      if (!ids.has(id)) return ids
      const next = new Set(ids)
      next.delete(id)
      return next
    })
  }
  useLayoutEffect(() => {
    const trips = active.current
    const before = previous.current
    const next = transfers ? new Set(nodes.map((n) => n.id)) : null
    previous.current = next
    for (const [id, trip] of trips) {
      if (!next?.has(id)) {
        trip.control.stop()
        trip.clear()
        trips.delete(id)
        landed(id)
      } else if (transfers?.paused) trip.control.pause()
      else if (trip.control.state === 'paused') trip.control.play()
    }
    if (!transfers || !svg.current || !before) return
    const source = new Map(links.map((l) => [l.to, l.from]))
    const origins = new Set(source.values())
    for (const { id } of nodes) {
      // A refresh may catch several stages at once. Settle intermediate
      // visits immediately, and animate only the newest handoff.
      if (before.has(id)) continue
      const from = source.get(id)
      if (from) {
        const prior = trips.get(from)
        if (prior) {
          prior.control.stop()
          prior.clear()
          trips.delete(from)
          landed(from)
        }
      }
      if (origins.has(id)) continue
      const key = CSS.escape(id)
      const node = svg.current.querySelector<SVGGElement>(`[data-node="${key}"]`)
      const link = svg.current.querySelector<SVGPathElement>(`[data-destination="${key}"]`)
      const ribbon = svg.current.querySelector<SVGPathElement>(`[data-transfer="${key}"]`)
      if (!node?.querySelector('.ds-radial-dot') || !ribbon) continue
      if (transfers.progressRing) setPending((ids) => new Set(ids).add(id))
      trips.set(
        id,
        arrive(
          node,
          link,
          ribbon,
          !!transfers.paused,
          () => landed(id),
          () => trips.delete(id),
        ),
      )
    }
  }, [svg, nodes, links, transfers])
  useLayoutEffect(
    () => () => {
      for (const trip of active.current.values()) {
        trip.control.stop()
        trip.clear()
      }
      active.current.clear()
      previous.current = null
    },
    [],
  )
  return pending
}
