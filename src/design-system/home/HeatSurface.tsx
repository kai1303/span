import { useEffect, useEffectEvent, useRef, useState, useMemo } from 'react'
import type { Grid, Day, Projection } from './isometric'
import { project, home, clamp } from './scene/camera'
import { useCamera } from './scene/useCamera'
import { useInspection } from './scene/useInspection'
import { Axes } from './scene/Axes'
import { Tiles } from './scene/Tiles'
import { Controls } from './scene/Controls'
import { Stack, type HeatDetail } from './scene/Stack'

type Props = {
  grid: Grid
  selected?: Day
  describe: (index: number, compact?: boolean) => string
  details?: (date: string) => HeatDetail[]
  select: (date: string) => void
  switchView: (view: Projection) => void
}
export function HeatSurface({ grid, selected, describe, details, select, switchView }: Props) {
  const root = useRef<HTMLDivElement>(null)
  const [hovered, hover] = useState('')
  const [focused, focus] = useState('')
  const [last, setLast] = useState('')
  const { focus: target, progress } = useInspection(selected)
  const { stage, size, pose, zoom, reset, gestures, moved, dragging } = useCamera(grid.depth && !selected)
  const scene = useMemo(
    () => project(grid, size, pose, target, progress),
    [grid, size, pose, target, progress],
  )
  const tile = scene.tiles.find((t) => t.date === target?.date)
  const highlight = target || dragging ? '' : hovered || focused
  const hot = scene.tiles.find((t) => t.date === highlight)
  const active = selected ?? grid.days.find((d) => d.date === (focused || last)) ?? grid.days.at(-1)!
  const show = (date: string) => {
    hover('')
    if (!date && selected) reset()
    if (date) setLast(date)
    if (date !== selected?.date && (date || selected)) select(date)
  }
  const restore = () => {
    if (selected) show('')
    else {
      hover('')
      reset()
    }
  }
  const outside = useEffectEvent((e: PointerEvent) => {
    if ((selected || pose !== home) && !root.current?.contains(e.target as Node)) restore()
  })
  const escape = useEffectEvent((e: KeyboardEvent) => {
    if (e.key === 'Escape' && (selected || pose !== home)) {
      e.preventDefault()
      restore()
    }
  })
  useEffect(() => {
    const down = (e: PointerEvent) => outside(e)
    const key = (e: KeyboardEvent) => escape(e)
    document.addEventListener('pointerdown', down)
    document.addEventListener('keydown', key)
    return () => {
      document.removeEventListener('pointerdown', down)
      document.removeEventListener('keydown', key)
    }
  }, [])
  return (
    <div ref={root}>
      <Controls
        {...{ grid, selected, switchView }}
        describe={(i) => describe(i, size.width < 410)}
        shown={hot ?? active}
        zoom={pose.zoom}
        scale={zoom}
        reset={restore}
        select={show}
      />
      <div
        ref={stage}
        {...gestures}
        className="iso-stage"
        data-depth={grid.depth}
        data-drag={dragging}
        data-detail={!!selected}
        onClickCapture={(e) => {
          if (e.detail && moved.current) {
            e.stopPropagation()
            moved.current = false
          }
        }}
        onClick={(e) => {
          if (e.target === stage.current || e.target instanceof SVGSVGElement) restore()
        }}
        onDoubleClick={restore}
        onKeyDown={(e) => {
          if (!grid.depth || selected || !['+', '=', '-', '0'].includes(e.key)) return
          e.preventDefault()
          if (e.key === '0') restore()
          else zoom(e.key === '-' ? 1 / 1.35 : 1.35)
        }}
        onPointerLeave={() => hover('')}
      >
        <svg
          key={String(grid.depth)}
          className="iso-field"
          viewBox={`0 0 ${size.width} ${size.height}`}
          role="group"
          aria-label="Daily activity"
        >
          {!target && <Axes {...{ scene, grid, size }} zoom={pose.zoom} />}
          <Tiles
            {...{ scene, grid, highlight, describe, progress, hover }}
            active={active.date}
            selected={selected?.date ?? ''}
            focus={(date) => {
              focus(date)
              if (date) {
                setLast(date)
                hover('')
              }
            }}
            select={show}
            zoom={pose.zoom}
          />
        </svg>
        {hot && (
          <div
            className="iso-tip"
            role="tooltip"
            style={{
              left: clamp(hot.center.x, 96, size.width - 96),
              top: Math.max(2, hot.center.y - hot.h - 49),
            }}
          >
            {describe(hot.index)}
          </div>
        )}
        {target && tile && (
          <Stack
            flat={!grid.depth}
            faces={scene.faces}
            key={target.date}
            {...{ tile, size, progress }}
            active={!!selected}
            details={details?.(target.date) ?? (target.value ? [{ label: describe(target.index) }] : [])}
          />
        )}
      </div>
    </div>
  )
}
