import { useCallback, useEffect, useRef, useState, type PointerEvent } from 'react'
import { animate, useMotionValue, useTransform } from 'motion/react'
import { useControlMotion } from './motion'
import { networkWidth } from './mapLabels'
import type { MapPoint } from './radialLayout'

const diameter = 760
export function useMapViewport() {
  const ref = useRef<SVGSVGElement>(null)
  const [size, setSize] = useState({ width: diameter, height: diameter })
  useEffect(() => {
    const svg = ref.current!
    const observer = new ResizeObserver(
      ([
        {
          contentRect: { width, height },
        },
      ]) => {
        if (width && height) setSize({ width, height })
      },
    )
    observer.observe(svg)
    return () => observer.disconnect()
  }, [])
  return { ref, ...size }
}

export function useMapCamera(
  { ref, width, height }: ReturnType<typeof useMapViewport>,
  ring: boolean,
  center?: string,
  point?: MapPoint,
  sector?: { name: string; focus: MapPoint & { width: number; height: number } },
  flat = false,
) {
  const { reduced } = useControlMotion()
  const unit = Math.max((ring ? diameter : networkWidth) / width, diameter / height)
  const x = useMotionValue(0),
    y = useMotionValue(0),
    scale = useMotionValue(1)
  // At phone scale, reveal the secondary labels only once zoom makes them readable.
  const detailOpacity = useTransform(() => Math.min(1, Math.max(0, (scale.get() / unit - 0.6) * 10)))
  const detailPointer = useTransform(detailOpacity, (opacity) =>
    opacity > 0.5 ? ('auto' as const) : ('none' as const),
  )
  const viewBox = useTransform(() => {
    const pixel = unit / scale.get()
    return [
      x.get() - (width * pixel) / 2,
      y.get() - (height * pixel) / 2,
      width * pixel,
      height * pixel,
    ].join(' ')
  })
  const move = useCallback(
    (to: MapPoint, z: number, duration = 0.34) => {
      for (const [value, end] of [
        [x, to.x],
        [y, to.y],
        [scale, z],
      ] as const) {
        if (reduced || !duration) value.jump(end)
        else animate(value, end, { duration, ease: [0.22, 0.72, 0.2, 1] })
      }
    },
    [x, y, scale, reduced],
  )
  // A data refresh must not interrupt a manual pan or zoom on the same selection.
  const manual = useRef<string | null>(null)
  const group = sector?.name
  const selection = JSON.stringify([ring, center, group, flat])
  const frame = sector?.focus
  const zoomToFit = frame ? Math.min(8, (width * unit) / frame.width, (height * unit) / frame.height) : 1
  const tx = point?.x ?? frame?.x ?? 0
  const ty = point?.y ?? frame?.y ?? 0
  useEffect(() => {
    if (manual.current === selection) return
    manual.current = null
    // Follow a record at its existing coordinates, retaining a closer manual zoom.
    move({ x: tx, y: ty }, center ? Math.max(2.15, scale.get()) : zoomToFit)
  }, [tx, ty, selection, move, zoomToFit, center, scale])
  const zoom = useCallback(
    (factor: number, dx = 0, dy = 0, duration = 0.25) => {
      manual.current = selection
      const z = Math.max(0.6, Math.min(8, scale.get() * factor))
      const delta = unit * (1 / scale.get() - 1 / z)
      move({ x: x.get() + dx * delta, y: y.get() + dy * delta }, z, duration)
    },
    [scale, x, y, unit, move, selection],
  )
  useEffect(() => {
    if (flat) return
    const svg = ref.current!
    function wheel(e: WheelEvent) {
      e.preventDefault()
      const rect = svg.getBoundingClientRect()
      zoom(
        Math.exp(-e.deltaY * (e.ctrlKey ? 0.012 : 0.002)),
        e.clientX - rect.left - rect.width / 2,
        e.clientY - rect.top - rect.height / 2,
        0,
      )
    }
    svg.addEventListener('wheel', wheel, { passive: false })
    return () => svg.removeEventListener('wheel', wheel)
  }, [zoom, ref, flat])
  const drag = useRef<{ id: number; start: MapPoint; client: MapPoint } | null>(null)
  const moved = useRef(false)
  return {
    ref,
    unit,
    viewBox,
    detailOpacity,
    detailPointer,
    zoom,
    reset: () => {
      manual.current = null
      if (!center && !group) move({ x: 0, y: 0 }, 1)
    },
    handlers: {
      onPointerDown(e: PointerEvent<SVGSVGElement>) {
        if (e.button !== 0 || !e.isPrimary) return
        moved.current = false
        drag.current = {
          id: e.pointerId,
          start: { x: x.get(), y: y.get() },
          client: { x: e.clientX, y: e.clientY },
        }
      },
      onPointerMove(e: PointerEvent<SVGSVGElement>) {
        const d = drag.current
        if (!d || e.pointerId !== d.id || !e.buttons) return
        const dx = e.clientX - d.client.x,
          dy = e.clientY - d.client.y
        if (!moved.current && Math.hypot(dx, dy) < 4) return
        moved.current = true
        manual.current = selection
        e.currentTarget.setPointerCapture(e.pointerId)
        const pixel = unit / scale.get()
        move({ x: d.start.x - dx * pixel, y: d.start.y - dy * pixel }, scale.get(), 0)
      },
      onPointerUp() {
        drag.current = null
      },
      onPointerCancel() {
        drag.current = null
      },
      onClickCapture(e: React.MouseEvent) {
        if (moved.current && e.detail) e.stopPropagation()
      },
    },
  }
}
