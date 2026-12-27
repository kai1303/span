import { useState } from 'react'
import { motion } from 'motion/react'
import { Pin } from 'lucide-react'
import { Button } from './primitives'
import { useControlMotion } from './motion'
import { RadarAxes } from './RadarAxes'
import { RadarPlot } from './RadarPlot'
import { nextSeries } from './radarFocus'
import type { RadarSeries } from './radarSeries'
import { useRadarFocus, type RadarFocus } from './useRadarFocus'
import './radar.css'

type Props = {
  label: string
  axes: string[]
  series: RadarSeries[]
  max: number
  focus?: RadarFocus
  readout?: (axis: number) => string
}

export function RadarChart(props: Props) {
  const local = useRadarFocus(props.axes.length)
  const { label, axes, series, max, focus = local, readout } = props
  const { active, pinned } = focus
  const [layer, emphasize] = useState<string>()
  const [hidden, setHidden] = useState<string[]>([])
  const { reveal, reduced } = useControlMotion()
  const count = axes.length
  if (count < 3 || !Number.isInteger(max) || max < 1) return null
  if (!series.length) {
    return (
      <motion.div className="ds-radar" {...reveal}>
        <svg viewBox="0 0 372 268" role="img" aria-label={label}>
          <RadarAxes axes={axes} max={max} />
        </svg>
      </motion.div>
    )
  }
  const shown = series.filter((s) => !hidden.includes(s.label))
  const current = active === undefined ? '' : (readout?.(active) ?? axes[active])
  const reading =
    active === undefined ? '' : series.map((s) => s.label + ' ' + (s.values[active] ?? 'unrated')).join(', ')
  const navigation = focus.focus()
  const selected = active !== undefined && active === pinned
  return (
    <motion.div className="ds-radar" onKeyDown={focus.escape} {...reveal}>
      <svg
        viewBox="0 0 372 268"
        role="img"
        tabIndex={0}
        aria-label={label}
        aria-description="Left and right explore axes. Up and down compare visible series. Enter or Space pins an axis. Escape clears the selection."
        {...navigation}
        onBlur={() => {
          emphasize(undefined)
          navigation.onBlur()
        }}
        onPointerMove={() => {
          if (layer) emphasize(undefined)
        }}
        onKeyDown={(event) => {
          if (event.altKey || event.ctrlKey || event.metaKey) return
          const next = nextSeries(
            event.key,
            layer,
            shown.map((s) => s.label),
          )
          if (next !== undefined) {
            event.preventDefault()
            event.stopPropagation()
            if (active === undefined) focus.start()
            emphasize(next)
            return
          }
          if (event.key === 'Escape' && layer) {
            emphasize(undefined)
            event.preventDefault()
            event.stopPropagation()
            focus.clear()
            return
          }
          navigation.onKeyDown(event)
        }}
      >
        <RadarAxes axes={axes} max={max} focus={focus} />
        <RadarPlot series={shown} max={max} count={count} active={active} layer={layer} />
        {max <= 6 &&
          Array.from({ length: max }, (_, i) => (
            <text
              className="ds-radar-tick"
              aria-hidden
              key={i}
              x={169}
              y={138 - (104 * (i + 1)) / max}
              textAnchor="middle"
            >
              {i + 1}
            </text>
          ))}
      </svg>
      <div className="ds-radar-announcement" role="status">
        {[selected ? 'Pinned' : '', current, reading, layer && layer + ' highlighted']
          .filter(Boolean)
          .join('. ')}
      </div>
      <div className="line ds-radar-reading" aria-hidden>
        {selected && <Pin />}
        <motion.span
          key={current}
          initial={reduced ? false : { opacity: 0.55 }}
          animate={{ opacity: 1 }}
          transition={{ duration: reduced ? 0 : active === undefined ? 0.18 : 0.15 }}
        >
          {current || 'Hover to compare · Click to pin'}
        </motion.span>
      </div>
      <div className="line ds-radar-key" role="group" aria-label={label + ' layers'}>
        {series.map(({ label, color, dashed, values }) => {
          const enabled = !hidden.includes(label)
          return (
            <Button
              key={label}
              variant="quiet"
              aria-pressed={enabled}
              data-emphasis={layer === label}
              onPointerMove={() => enabled && layer !== label && emphasize(label)}
              onPointerLeave={() => emphasize(undefined)}
              onFocus={(e) => enabled && e.currentTarget.matches(':focus-visible') && emphasize(label)}
              onBlur={() => emphasize(undefined)}
              disabled={enabled && shown.length === 1}
              onClick={() => {
                emphasize(undefined)
                setHidden(enabled ? [...hidden, label] : hidden.filter((n) => n !== label))
              }}
            >
              <span aria-hidden style={{ borderColor: color, borderTopStyle: dashed ? 'dashed' : 'solid' }} />
              {label}
              <b aria-hidden style={{ color }}>
                {active !== undefined ? (values[active] ?? '—') : null}
              </b>
            </Button>
          )
        })}
      </div>
    </motion.div>
  )
}
