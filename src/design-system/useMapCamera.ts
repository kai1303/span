import { useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
import { animate, useMotionValue, useTransform } from 'motion/react'
import { useControlMotion } from './motion'
import { networkWidth } from './mapLabels'
import type { MapPoint } from './radialLayout'

const diameter = 760
export function useMapViewport(overlay?: HTMLElement | null) {
  const ref = useRef<SVGSVGElement>(null)
  const [size, setSize] = useState({
    width: diameter,
    height: diameter,
    availableWidth: diameter,
    availableHeight: diameter,
  })
  useLayoutEffect(() => {
    const svg = ref.current!
    function measure() {
      const { width, height, left, top } = svg.getBoundingClientRect()
      if (!width || !height) return
      let availableWidth = width,
        availableHeight = height
      // A fixed corner preview scales during entry. Its layout offsets give the final resting bounds.
      if (overlay) {
        const beside = Math.min(width, Math.max(0, overlay.offsetLeft - left - 10))
        const above = Math.min(height, Math.max(0, overlay.offsetTop - top - 10))
        if (beside < width && above < height) {
          if (beside * height >= above * width && beside > 0) availableWidth = beside
          else if (above > 0) availableHeight = above
        }
      }
      setSize((prev) =>
        prev.width === width &&
        prev.height === height &&
        prev.availableWidth === availableWidth &&
        prev.availableHeight === availableHeight
          ? prev
          : { width, height, availableWidth, availableHeight },
      )
    }
    const observer = new ResizeObserver(measure)
    observer.observe(svg)
    if (overlay) {
      observer.observe(overlay)
      window.addEventListener('scroll', measure, true)
      window.addEventListener('resize', measure)
    }
    measure()
    return () => {
      observer.disconnect()
      window.removeEventListener('scroll', measure, true)
      window.removeEventListener('resize', measure)
    }
  }, [overlay])
  return { ref, ...size }
}

export function useMapCamera(
  { ref, width, height, availableWidth, availableHeight }: ReturnType<typeof useMapViewport>,
  ring: boolean,
  center?: string,
  point?: MapPoint,
  sector?: { name: string; focus: MapPoint & { width: number; height: number } },
  flowKey?: string,
  depth = 0,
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
  const selection = JSON.stringify([ring, center, group, flowKey, depth])
  // Reframe each neighborhood independently, so deeper visits never run out of zoom.
  const previousDepth = useRef(depth)
  useLayoutEffect(() => {
    const last = previousDepth.current
    previousDepth.current = depth
    if (last === depth) return
    manual.current = null
    if (!reduced) scale.jump(depth > last ? 0.62 : 1.36)
  }, [depth, scale, reduced])
  const frame = sector?.focus
  const zoomToFit = frame ? Math.min(8, (width * unit) / frame.width, (height * unit) / frame.height) : 1
  const tx = point?.x ?? frame?.x ?? 0
  const ty = point?.y ?? frame?.y ?? 0
  const dx = center || flowKey ? (width - availableWidth) / 2 : 0
  const dy = center || flowKey ? (height - availableHeight) / 2 : 0
  useEffect(() => {
    if (manual.current === selection) return
    manual.current = null
    // Follow a record at its existing coordinates, retaining a closer manual zoom.
    const z = center ? Math.max(2.15, scale.get()) : zoomToFit
    move({ x: tx + (dx * unit) / z, y: ty + (dy * unit) / z }, z)
  }, [tx, ty, dx, dy, unit, selection, move, zoomToFit, center, scale])
  const zoom = useCallback(
    (factor: number, anchorX?: number, anchorY = -dy, duration = 0.25) => {
      manual.current = selection
      const z = Math.max(0.6, Math.min(8, scale.get() * factor))
      const delta = unit * (1 / scale.get() - 1 / z)
      // Keep the Sankey's first column in view until the user pans away from it.
      const left = x.get() / unit - width / (2 * scale.get())
      const aligned = flowKey && Math.abs(left + availableWidth / 2) < 1
      const origin = anchorX ?? (aligned ? -width / 2 : -dx)
      move({ x: x.get() + origin * delta, y: y.get() + anchorY * delta }, z, duration)
    },
    [scale, x, y, unit, move, selection, dx, dy, width, availableWidth, flowKey],
  )
  useEffect(() => {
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
  }, [zoom, ref])
  const drag = useRef<{ id: number; start: MapPoint; client: MapPoint } | null>(null)
  const moved = useRef(false)
  return {
    ref,
    unit,
    viewBox,
    detailOpacity,
    detailPointer,
    zoom,
    zoomOn(point: MapPoint) {
      manual.current = selection
      move(point, Math.min(8, Math.max(1, scale.get()) * 1.35), 0.25)
    },
    reset: () => {
      manual.current = null
      if (!center && !group) move({ x: dx * unit, y: dy * unit }, 1)
    },
    reveal(point: MapPoint) {
      if (!flowKey || manual.current !== selection) return
      const pixel = unit / scale.get()
      const shift = (offset: number, span: number) => {
        const limit = Math.max(0, span / 2 - 24) * pixel
        return offset - Math.max(-limit, Math.min(limit, offset))
      }
      const sx = shift(point.x - x.get() + dx * pixel, availableWidth)
      const sy = shift(point.y - y.get() + dy * pixel, availableHeight)
      if (sx || sy) move({ x: x.get() + sx, y: y.get() + sy }, scale.get(), 0.16)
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
