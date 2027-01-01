// Adapted from Illos AgentRunTrace. See Illos-LICENSE.txt for code and artwork terms.
import { animate } from 'motion'
import { useId, useLayoutEffect, useMemo, useRef } from 'react'
import shop from './agent-shop.svg?raw'

export type Station = 'plan' | 'search' | 'read' | 'tool' | 'write' | 'test' | 'sum'
// The rail in the drawing's floor units: down the left side, round the corner, along the right. The cart is drawn at the last stop.
const RAIL = 84
const END = 340
const STOPS: Record<Station, [number, number]> = {
  plan: [RAIL, 304],
  search: [RAIL, 208],
  read: [RAIL, 112],
  tool: [RAIL, RAIL],
  write: [112, RAIL],
  test: [208, RAIL],
  sum: [304, RAIL],
}
const along = ([x, y]: [number, number]) => (x <= RAIL ? END - y : END - RAIL + (x - RAIL))
const onRail = (u: number): [number, number] =>
  u <= END - RAIL ? [RAIL, END - u] : [u - END + 2 * RAIL, RAIL]
const inOut = (p: number) => (p < 0.5 ? 4 * p * p * p : 1 - (-2 * p + 2) ** 3 / 2)

type Props = {
  at: Station
  result: 'pass' | 'fail' | 'pending'
  instant: boolean
  available: Station[]
  select: (station: Station) => void
}

export function AgentWorkshop({ at, result, instant, available, select }: Props) {
  const stage = useRef<HTMLDivElement>(null)
  const cart = useRef(along(STOPS[at]))
  const id = useId()
  // Only the bundled illustration enters this HTML sink. Namespace clip paths for multiple instances.
  const markup = useMemo(() => ({ __html: shop.replaceAll('li-agent-shop-', id + '-') }), [id])

  useLayoutEffect(() => {
    const svg = stage.current!.querySelector('svg')!
    const el = svg.querySelector<SVGGElement>('.cart')!
    svg.setAttribute('data-illos-step', at)
    svg.toggleAttribute('data-illos-instant', instant)
    const place = (u: number) => {
      cart.current = u
      const [x, y] = onRail(u)
      const [dx, dy] = [x - STOPS.sum[0], y - STOPS.sum[1]]
      el.style.transform = `translate(${((dx - dy) * Math.cos(Math.PI / 6)).toFixed(2)}px,${((dx + dy) / 2).toFixed(2)}px)`
    }
    const [from, to] = [cart.current, along(STOPS[at])]
    function arrive() {
      place(to)
      svg.setAttribute('data-illos-at', at)
    }
    if (instant || from === to) return arrive()
    svg.setAttribute('data-illos-at', '')
    const drive = animate(from, to, {
      duration: Math.min(220 + Math.abs(to - from) * 1.2, 700) / 1000,
      ease: inOut,
      onUpdate: place,
      onComplete: arrive,
    })
    return () => drive.stop()
  }, [at, instant])

  useLayoutEffect(() => {
    const svg = stage.current!.querySelector('svg')!
    svg.setAttribute('data-illos-result', result)
    for (const station of svg.querySelectorAll('.st')) {
      station.toggleAttribute(
        'data-enabled',
        available.some((name) => station.classList.contains('st-' + name)),
      )
    }
  }, [available, result])

  return (
    <div
      className="ds-agent-workshop"
      ref={stage}
      aria-hidden="true"
      onClick={(event) => {
        const station = (event.target as Element).closest('.st')
        const hit = available.find((name) => station?.classList.contains('st-' + name))
        if (hit) select(hit)
      }}
      dangerouslySetInnerHTML={markup}
    />
  )
}
