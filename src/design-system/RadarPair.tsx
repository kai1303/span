import type { ReactNode } from 'react'
import { motion } from 'motion/react'
import { useControlMotion } from './motion'
import { RadarAxes } from './RadarAxes'
import { RadarPairPlot } from './RadarPairPlot'
import { useRadarFocus, type RadarFocus } from './useRadarFocus'
import './radar.css'
import './radar-pair.css'

type Series = { label: string; values: (number | undefined)[] }
type Props = {
  label: string
  axes: string[]
  max: number
  series: [Series, Series]
  focus?: RadarFocus
  initialAxis?: number
  axisName?: (index: number) => string
  detail?: (index: number) => ReactNode
  action?: (index: number) => ReactNode
}

export function RadarPair({
  label,
  axes,
  max,
  series,
  focus,
  initialAxis = 0,
  axisName,
  detail,
  action,
}: Props) {
  const local = useRadarFocus(axes.length, true)
  const { reveal } = useControlMotion()
  const control = focus ?? local
  const active = control.active ?? initialAxis
  const navigation = control.focus(undefined, initialAxis)
  if (axes.length < 3 || max < 1 || series.some((s) => s.values.length !== axes.length)) return null
  return (
    <motion.div
      className="ds-radar-pair"
      {...reveal}
      onPointerLeave={control.pointer(active).onPointerLeave}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) navigation.onBlur()
      }}
      onKeyDown={control.escape}
    >
      <div
        className="rp-plots"
        role="group"
        tabIndex={0}
        aria-label={label}
        aria-description="Use arrow keys to explore both charts. Enter pins a skill and Escape clears it."
        onFocus={navigation.onFocus}
        onKeyDown={navigation.onKeyDown}
      >
        {series.map(({ label: title, values }, i) => {
          const rated = values.filter((v) => v !== undefined).length
          return (
            <div key={i} className="ds-radar rp-side" data-side={i}>
              <div className="line rp-title">
                {title}
                {rated < axes.length && (
                  <small>
                    {rated}/{axes.length} rated
                  </small>
                )}
              </div>
              <svg
                viewBox="-39 -4 450 276"
                role="img"
                aria-label={title}
                aria-description={axes.map((name, j) => name + ' ' + (values[j] ?? 'unrated')).join(', ')}
              >
                <RadarAxes axes={axes} max={max} scores={values} focus={{ ...control, active }} />
                <RadarPairPlot values={values} active={active} max={max} />
              </svg>
            </div>
          )
        })}
      </div>
      <div className="rp-footer">
        <div className="rp-reading" role="status" aria-atomic="true">
          <strong>{axisName?.(active) ?? axes[active]}</strong>
          {series.map((s, i) => (
            <span key={i} data-side={i}>
              {s.label} <b>{s.values[active] ?? '—'}</b>
            </span>
          ))}
          {detail?.(active)}
        </div>
        {action?.(active)}
      </div>
    </motion.div>
  )
}
