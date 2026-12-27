import { type CSSProperties, type ReactNode } from 'react'
import { ProgressBar } from '../../design-system'
import { rangeLabel, type Axis } from './roadmapAxis'
import type { Lane, Plan } from './roadmap'
import './roadmap-track.css'

export function RoadmapHeader({ axis, plan }: { axis: Axis; plan: Plan }) {
  return (
    <div className="rm-grid rm-head">
      <div className="rm-caption">
        <span>Project</span>
        <small aria-live="polite">{rangeLabel(plan)}</small>
      </div>
      <div className="rm-axis">
        {axis.bands.map(({ label, left, width }) => (
          <span
            className="rm-month"
            key={left}
            style={{ left: left + '%', width: width + '%' }}
            title={label}
          >
            <span>{label}</span>
          </span>
        ))}
        {axis.ticks.map(({ label, left }) => {
          // On narrow tracks the Today label is inset from the ends to keep it readable.
          const distance = axis.today === undefined ? 100 : Math.abs(left - axis.today)
          const narrowDistance =
            axis.today === undefined ? 100 : Math.abs(left - Math.min(91, Math.max(9, axis.today)))
          return (
            <small
              className="rm-tick"
              key={left}
              style={{ left: left + '%' }}
              data-near={distance < 7 ? 'close' : narrowDistance < 13 ? 'near' : undefined}
            >
              {label}
            </small>
          )
        })}
        {axis.today !== undefined && (
          <span className="rm-today" style={{ '--position': axis.today + '%' } as CSSProperties}>
            Today
          </span>
        )}
      </div>
    </div>
  )
}

export function Track({ axis, children }: { axis: Axis; children: ReactNode }) {
  return (
    <span className="rm-track">
      {axis.ticks.map((t) => (
        <i key={t.left} style={{ left: t.left + '%' }} />
      ))}
      {axis.today !== undefined && <i className="rm-now" style={{ left: axis.today + '%' }} />}
      {children}
    </span>
  )
}

type Props = { lane: Lane; color: string; complete: number; total: number }
export function Duration({ lane, color, complete, total }: Props) {
  const percent = total ? Math.round((100 * complete) / total) : 0
  const style = { '--tone': color, left: lane.left + '%', width: lane.width + '%' } as CSSProperties
  const label = total ? complete + ' of ' + total + ' tasks completed' : 'No tasks'
  return (
    <span
      className="rm-duration"
      style={style}
      title={label}
      data-start={lane.clippedStart || undefined}
      data-end={lane.clippedEnd || undefined}
      data-right={lane.left > 50 || undefined}
    >
      <ProgressBar label={label} value={percent} />
      <span aria-hidden className="rm-percent">
        {total ? percent + '%' : '—'}
      </span>
    </span>
  )
}
