import { MotionButton } from '../primitives'
import { motion, useInView, useReducedMotion } from 'motion/react'
import { useRef, useState } from 'react'
import { color, number, blank, type Props, type Slice } from './chartTheme'
export function DonutChart({
  label,
  data,
  unit = '',
  onSelect,
  selected,
  showValues = true,
}: Props & { data: Slice[]; onSelect?: (label: string) => void; selected?: string; showValues?: boolean }) {
  const reduced = useReducedMotion()
  const ring = useRef<SVGSVGElement>(null)
  const inView = useInView(ring, { once: true })
  const [active, select] = useState<number>()
  const [focusedSlice, focusSlice] = useState<number>()
  const slices = data.filter((d) => Number.isFinite(d.value) && d.value > 0)
  const total = slices.reduce((sum, s) => sum + s.value, 0)
  if (!total) return blank
  const current = active ?? focusedSlice ?? slices.findIndex((s) => s.label === selected)
  const focus = current === undefined ? undefined : slices[current]
  // A circumference of 100 makes each dash length a percentage.
  let offset = 0
  return (
    <div className="hm-donut" role="group" aria-label={label}>
      <div className="hm-ring" aria-hidden>
        <svg ref={ring} viewBox="0 0 38 38" fill="none">
          {slices.map((s, i) => {
            const start = offset
            const length = (s.value / total) * 100
            offset += length
            const gap = slices.length === 1 ? 0 : Math.min(0.55, length / 5)
            return (
              <motion.circle
                key={s.label}
                cx={19}
                cy={19}
                r={100 / (2 * Math.PI)}
                stroke={s.color ?? color(i)}
                transform="rotate(-90 19 19)"
                initial={reduced ? false : { strokeDasharray: '0 100', strokeDashoffset: 0 }}
                animate={{
                  strokeDasharray: (inView || reduced ? length - gap : 0) + ' 100',
                  strokeDashoffset: inView || reduced ? -start : 0,
                  opacity: focus && focus !== s ? 0.32 : 1,
                  strokeWidth: focus === s && !reduced ? 5 : 4,
                }}
                transition={{
                  duration: reduced ? 0 : 0.16,
                  strokeDasharray: { duration: reduced ? 0 : 0.58, ease: 'easeOut' },
                  strokeDashoffset: { duration: reduced ? 0 : 0.58, ease: 'easeOut' },
                }}
                onClick={onSelect ? () => onSelect(s.label) : undefined}
                style={{ cursor: onSelect ? 'pointer' : undefined }}
                onHoverStart={() => select(i)}
                onHoverEnd={() => select(undefined)}
              />
            )
          })}
        </svg>
        <div>
          {showValues ? (
            <>
              <strong>
                {number(focus?.value ?? total)}
                {unit}
              </strong>
              <small>{focus ? Math.round((focus.value / total) * 100) + '%' : 'Total'}</small>
            </>
          ) : (
            <small>{focus?.label ?? label}</small>
          )}
        </div>
      </div>
      <div className="hm-key">
        {slices.map((s, i) => (
          <MotionButton
            type="button"
            key={s.label}
            whileHover={reduced ? undefined : { x: 2 }}
            transition={{ duration: 0.14 }}
            onHoverStart={() => select(i)}
            onHoverEnd={() => select(undefined)}
            onFocus={(e) => {
              if (e.currentTarget.matches(':focus-visible')) focusSlice(i)
            }}
            onBlur={() => focusSlice(undefined)}
            onClick={(e) => {
              onSelect?.(s.label)
              e.currentTarget.focus()
              if (!onSelect && (e.detail === 0 || active === undefined)) focusSlice(i)
            }}
            aria-pressed={onSelect ? selected === s.label : undefined}
            aria-label={
              s.label + ', ' + number(s.value) + unit + ', ' + number((s.value / total) * 100) + '%'
            }
          >
            <i style={{ background: s.color ?? color(i) }} />
            {s.label}
            {showValues && (
              <span>
                {number(s.value)}
                {unit}
              </span>
            )}
          </MotionButton>
        ))}
      </div>
    </div>
  )
}
