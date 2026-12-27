import type { ReactNode } from 'react'
import { motion, useReducedMotion } from 'motion/react'
import { blank } from '../home/chartTheme'
import type { Projection } from '../home/isometric'
import { clamp } from '../home/scene/camera'
import { ChartTools } from './ChartTools'
import { projectPlot } from './project'
import { AreaCursor } from './AreaCursor'
import { StackLabels } from './StackLabels'
import { Solids } from './Solids'
import { Readout } from './Readout'
import { usePlot } from './usePlot'
import type { Plot } from './model'
import './plot.css'

export type PlotProps = { label: string; initialView?: Projection; height?: number; children?: ReactNode }
export const stageHeight = (height = 215) => Math.max(176, height)
type Props = PlotProps & { plot: Plot }
export function SpatialChart(props: Props) {
  if (!props.plot.items.length) return props.children ?? blank
  return <Scene {...props} />
}
function Scene({ label, plot, initialView = '3D', height, children }: Props) {
  const { root, camera, selected, highlight, pick, detail, mode, change, reset, active } = usePlot(
    plot,
    initialView,
  )
  const { size, stage, gestures, dragging, moved, zoom, pose } = camera
  const reduced = useReducedMotion()
  const flat = mode === '2D'
  const showOriginal = flat && !!children
  const drawing = projectPlot(plot, pose, size, selected, flat)
  const tip = selected === active ? undefined : drawing.shapes.find((s) => s.item === active)
  const summary = selected && plot.kind !== 'treemap' ? selected.label : plot.summary
  const transition = { duration: reduced ? 0 : 0.16 }
  const plotHeight = stageHeight(height)
  return (
    <div className="sp-chart" ref={root} role="group" aria-label={label + ' chart'}>
      <ChartTools {...{ mode, change, label, reset, detail, summary }} zoom={pose.zoom} scale={zoom} />
      {showOriginal && (
        <motion.div
          className="sp-flat"
          style={{ minHeight: plotHeight + 30 }}
          initial={reduced ? false : { opacity: 0.65 }}
          animate={{ opacity: 1 }}
          transition={transition}
        >
          {children}
        </motion.div>
      )}
      <div
        ref={stage}
        hidden={showOriginal}
        className="sp-stage"
        style={{ height: plotHeight }}
        data-drag={dragging}
        data-interactive={!flat && !selected}
        {...gestures}
        onClickCapture={(e) => {
          if (e.detail === 2) {
            e.stopPropagation()
            reset()
            return
          }
          if (e.detail && moved.current) {
            e.stopPropagation()
            moved.current = false
          }
        }}
        onClick={(e) => {
          if (e.target === stage.current || e.target instanceof SVGSVGElement) reset()
        }}
        onDoubleClick={reset}
        onPointerLeave={() => highlight('')}
        onKeyDown={(e) => {
          if (flat || selected || !['+', '=', '-', '0'].includes(e.key)) return
          e.preventDefault()
          if (e.key === '0') reset()
          else zoom(e.key === '-' ? 1 / 1.35 : 1.35)
        }}
      >
        {!showOriginal && (
          <motion.svg
            key={mode}
            className="sp-drawing"
            width={size.width}
            height={size.height}
            initial={reduced ? false : { opacity: 0.65 }}
            animate={{ opacity: 1 }}
            transition={transition}
            aria-label={label}
            role="group"
          >
            <Solids {...{ drawing, plot, selected, highlight, pick }} active={active?.id} />
            {drawing.stackLabels.length > 0 && (
              <StackLabels labels={drawing.stackLabels} active={active?.id ?? selected?.id} {...size} />
            )}
          </motion.svg>
        )}
        {drawing.alignedArea && !showOriginal && !dragging && !active && (
          <AreaCursor key={selected?.id ?? ''} drawing={drawing} stage={stage} width={size.width} />
        )}
        {tip && !showOriginal && !drawing.stackLabels.length && (
          <div
            role="tooltip"
            className="sp-tip"
            style={{ left: clamp(tip.x, 90, size.width - 90), top: clamp(tip.y - 62, 2, size.height - 50) }}
          >
            {tip.item.label} · {tip.item.value}
            {tip.item.note && <small>{tip.item.note}</small>}
          </div>
        )}
      </div>
      {!showOriginal && <Readout {...{ plot, selected, pick, highlight }} />}
    </div>
  )
}
