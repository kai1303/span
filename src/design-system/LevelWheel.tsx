import { motion } from 'motion/react'
import { useControlMotion } from './motion'
import { useRadarFocus, type RadarFocus } from './useRadarFocus'
import { WheelSector } from './WheelSector'
import './level-wheel.css'

type Reading = { value: string; caption: string }
type Axis = { label: string; value?: number; marker?: number; reading?: Reading }
type Props = {
  label: string
  axes: Axis[]
  summary: Reading
  levelsLabel: string
  markerLabel: string
  focus?: RadarFocus
  empty?: boolean
  chronological?: boolean
}

export function LevelWheel({
  label,
  axes,
  summary,
  levelsLabel,
  markerLabel,
  focus,
  empty,
  chronological,
}: Props) {
  const local = useRadarFocus(axes.length, true)
  const control = focus ?? local
  const { active, pinned } = control
  const { reveal, transition } = useControlMotion()
  const item = active === undefined ? undefined : axes[active]
  const reading = item?.reading ?? summary
  const count = axes.length
  if (count < 3) return null
  const announcement = item
    ? [
        pinned === active && 'Pinned',
        item.label,
        levelsLabel + ' ' + (item.value ?? 'unrated'),
        markerLabel + ' ' + (item.marker ?? 'unrated'),
        reading.value + ' ' + reading.caption,
      ]
        .filter(Boolean)
        .join(', ')
    : summary.value + ' ' + summary.caption
  return (
    <motion.div className="ds-level-wheel" {...reveal}>
      <svg
        viewBox="-244 -174 488 348"
        role="img"
        aria-label={label}
        tabIndex={empty ? undefined : 0}
        aria-description={
          empty
            ? undefined
            : 'Arrow keys explore levels. Enter or Space pins a segment. Escape clears the selection.'
        }
        {...(empty ? {} : control.focus())}
      >
        {axes.map((axis, index) => (
          <WheelSector
            key={axis.label}
            {...axis}
            index={index}
            count={count}
            control={empty ? undefined : control}
          />
        ))}
        <motion.circle
          r={39}
          fill="var(--raised)"
          stroke="var(--wheel-accent)"
          initial={false}
          animate={{ strokeOpacity: item ? 0.45 : 0 }}
          transition={transition}
        />
        <motion.text
          className="lw-value"
          key={reading.value}
          initial={{ opacity: 0.6 }}
          animate={{ opacity: 1 }}
          transition={transition}
          textAnchor="middle"
          y={1}
        >
          {reading.value}
        </motion.text>
        <text className="lw-caption" textAnchor="middle" y={18}>
          {reading.caption}
        </text>
      </svg>
      {!empty && (
        <>
          <span className="lw-live" role="status">
            {announcement}
          </span>
          <div className="line lw-key" data-chronological={chronological} aria-hidden>
            <span className="lw-fill">
              {levelsLabel}
              <b>{item && (item.value ?? '—')}</b>
            </span>
            <span className="lw-mark">
              {markerLabel}
              <b>{item && (item.marker ?? '—')}</b>
            </span>
          </div>
        </>
      )}
    </motion.div>
  )
}
