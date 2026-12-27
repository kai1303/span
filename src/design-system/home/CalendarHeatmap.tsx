import { MotionButton } from '../primitives'
import { motion, useReducedMotion } from 'motion/react'
import { useState, type KeyboardEvent } from 'react'
import { number, blank, type Props } from './chartTheme'
import { useChartReveal } from '../ChartMotion'
import { moveDay, parseDay } from '../dates'

export function CalendarHeatmap({
  label,
  data,
  endDate,
  weeks = 20,
  unit = '',
}: Props & {
  data: { date: string; value: number }[]
  endDate: string
  weeks?: number
}) {
  const reveal = useChartReveal()
  const reduced = useReducedMotion()
  const [focused, setFocus] = useState<string>()
  const [hover, setHover] = useState<string>()
  if (!data.length || weeks < 1 || !Number.isFinite(weeks) || !Number.isFinite(+parseDay(endDate)))
    return blank
  const last = (parseDay(endDate).getDay() + 6) % 7
  const count = (Math.floor(weeks) - 1) * 7 + last + 1
  const days = Array.from({ length: count }, (_, i) => moveDay(endDate, i + 1 - count))
  const values = new Map(data.map((d) => [d.date, d.value]))
  const max = Math.max(1, ...days.map((d) => values.get(d) ?? 0))
  const level = (d: string) => Math.ceil(((values.get(d) ?? 0) / max) * 4)
  const describe = (d: string) =>
    parseDay(d).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }) +
    ' · ' +
    (values.has(d) ? number(values.get(d)!) + unit : 'No data')
  const selected = focused && days.includes(focused) ? focused : endDate
  function navigate(e: KeyboardEvent<HTMLButtonElement>, i: number) {
    const delta = { ArrowLeft: -7, ArrowRight: 7, ArrowDown: 1, ArrowUp: -1 }[e.key]
    if (delta === undefined) return
    e.preventDefault()
    const target = Math.min(days.length - 1, Math.max(0, i + delta))
    e.currentTarget.parentElement?.querySelectorAll('button')[target].focus()
  }
  return (
    <div className="hm-heat" role="group" aria-label={label}>
      <div className="hm-weekdays">
        {['Mon', '', 'Wed', '', 'Fri', '', 'Sun'].map((s, i) => (
          <span key={i}>{s}</span>
        ))}
      </div>
      <motion.div
        {...reveal}
        key={endDate + '-' + weeks}
        className="hm-days"
        style={{ gridTemplateColumns: 'repeat(' + Math.floor(weeks) + ',minmax(0,1fr))' }}
      >
        {days.map((d, i) => (
          <MotionButton
            whileHover={reduced ? undefined : { scale: 1.14, filter: 'brightness(1.3)' }}
            whileFocus={reduced ? undefined : { scale: 1.12 }}
            transition={{ duration: 0.12 }}
            key={d}
            type="button"
            aria-label={describe(d)}
            tabIndex={selected === d ? 0 : -1}
            data-level={level(d)}
            aria-pressed={selected === d}
            onHoverStart={() => setHover(d)}
            onHoverEnd={() => setHover(undefined)}
            onFocus={() => setFocus(d)}
            onClick={() => setFocus(d)}
            onKeyDown={(e) => navigate(e, i)}
          />
        ))}
      </motion.div>
      <div className="hm-line">
        <small>{describe(hover ?? selected)}</small>
        <span>
          Less{' '}
          {[0, 1, 2, 3, 4].map((n) => (
            <i key={n} data-level={n} />
          ))}{' '}
          More
        </span>
      </div>
    </div>
  )
}
