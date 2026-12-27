import { Tooltip } from './Tooltip'
import { useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { motion } from 'motion/react'
import { calendarDays, moveDay, moveMonth, parseDay } from '../dates'
import { counts, months, periodDate, type Precision, type Boundary } from '../periods'
import { useControlMotion } from '../motion'
import { MotionButton } from './actions'

type GridProps = {
  cursor: string
  value: string
  valid: (day: string) => boolean
  choose: (day: string) => void
}

export function DateGrid({
  cursor,
  value,
  valid,
  choose,
  today,
  move,
}: GridProps & { today: string; move: (v: string) => void }) {
  const { interactive, transition } = useControlMotion()
  const grid = useRef<HTMLTableElement>(null)
  const refocus = useRef(false)
  const days = calendarDays(cursor, 0)
  const date = parseDay(cursor)
  const month = cursor.slice(0, 7)
  useLayoutEffect(() => {
    if (refocus.current) grid.current?.querySelector<HTMLButtonElement>('[tabindex="0"]')?.focus()
    refocus.current = false
  }, [cursor])
  function navigate(e: KeyboardEvent, key: string) {
    const weekday = parseDay(key).getDay()
    const offsets: Record<string, number> = {
      ArrowUp: -7,
      ArrowDown: 7,
      ArrowLeft: -1,
      ArrowRight: 1,
      Home: -weekday,
      End: 6 - weekday,
    }
    const n = offsets[e.key]
    const delta = e.shiftKey ? 12 : 1
    const target =
      typeof n === 'number'
        ? moveDay(key, n)
        : e.key === 'PageUp'
          ? moveMonth(key, -delta)
          : e.key === 'PageDown'
            ? moveMonth(key, delta)
            : undefined
    if (!target) return
    e.preventDefault()
    if (valid(target) && target !== cursor) {
      refocus.current = true
      move(target)
    }
  }
  function changeMonth(delta: number) {
    const next = moveMonth(cursor, delta)
    if (valid(next)) return move(next)
    const fallback = calendarDays(next, 0).find((key) => key.startsWith(next.slice(0, 7)) && valid(key))
    if (fallback) move(fallback)
  }
  return (
    <>
      <div className="ds-month-header">
        <span aria-live="polite">
          {months[date.getMonth()]} {date.getFullYear()}
        </span>
        <MotionButton
          {...interactive}
          aria-label="Previous month"
          disabled={!valid(moveDay(month + '-01', -1))}
          onClick={() => changeMonth(-1)}
        >
          <ChevronLeft />
        </MotionButton>
        <MotionButton
          {...interactive}
          aria-label="Next month"
          disabled={!valid(moveMonth(month + '-01', 1))}
          onClick={() => changeMonth(1)}
        >
          <ChevronRight />
        </MotionButton>
      </div>
      <table
        ref={grid}
        className="ds-days"
        role="grid"
        aria-label={months[date.getMonth()] + ' ' + date.getFullYear()}
      >
        <thead>
          <tr>
            {['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map((name) => (
              <th key={name} scope="col">
                {name}
              </th>
            ))}
          </tr>
        </thead>
        <motion.tbody key={month} initial={{ opacity: 0.6 }} animate={{ opacity: 1 }} transition={transition}>
          {Array.from({ length: 6 }, (_, i) => (
            <tr key={i}>
              {days.slice(i * 7, i * 7 + 7).map((key) => (
                <td key={key} aria-selected={key === value}>
                  <MotionButton
                    data-initial={key === cursor || undefined}
                    tabIndex={key === cursor ? 0 : -1}
                    aria-label={key}
                    aria-current={key === today ? 'date' : undefined}
                    data-outside={!key.startsWith(month) || undefined}
                    disabled={!valid(key)}
                    onClick={() => choose(key)}
                    onKeyDown={(e) => navigate(e, key)}
                    whileTap={{ opacity: 0.65 }}
                    transition={transition}
                  >
                    {Number(key.slice(-2))}
                  </MotionButton>
                </td>
              ))}
            </tr>
          ))}
        </motion.tbody>
      </table>
    </>
  )
}

export function PeriodGrid({
  cursor,
  value,
  valid,
  choose,
  mode,
  boundary,
}: GridProps & { mode: Exclude<Precision, 'Day'>; boundary: Boundary }) {
  const origin = parseDay(cursor).getFullYear()
  const ref = useRef<HTMLDivElement>(null)
  const { reveal } = useControlMotion()
  const [range, setRange] = useState({ start: Math.max(1000, origin - 4), end: Math.min(9999, origin + 5) })
  const count = counts[mode]
  useLayoutEffect(() => {
    const el = ref.current!
    el.scrollTop = el.querySelector<HTMLElement>('[data-origin]')!.offsetTop
  }, [mode, origin])
  return (
    <div ref={ref} className="ds-periods">
      {range.start > 1000 && (
        <MotionButton onClick={() => setRange({ ...range, start: Math.max(1000, range.start - 10) })}>
          Earlier years
        </MotionButton>
      )}
      {Array.from({ length: range.end - range.start + 1 }, (_, i) => {
        const year = range.start + i
        return (
          <div key={year} data-origin={year === origin || undefined}>
            {mode !== 'Year' && <div className="ds-year">{year}</div>}
            <motion.div
              {...reveal}
              className="ds-period-row"
              style={{ gridTemplateColumns: 'repeat(' + (count === 12 ? 3 : count) + ',1fr)' }}
            >
              {Array.from({ length: count }, (_, index) => {
                const key = periodDate(year, mode, index, boundary)
                const name =
                  mode === 'Year'
                    ? String(year)
                    : mode === 'Month'
                      ? months[index].slice(0, 3)
                      : mode[0] + (index + 1)
                const detail = (mode === 'Year' ? name : name + ' ' + year) + ' · ' + key
                return (
                  <Tooltip
                    key={key}
                    disabled={!valid(key)}
                    aria-pressed={key === value}
                    aria-label={detail}
                    hint={detail}
                    onClick={() => choose(key)}
                    whileTap={{ opacity: 0.75 }}
                  >
                    {name}
                  </Tooltip>
                )
              })}
            </motion.div>
          </div>
        )
      })}
      {range.end < 9999 && (
        <MotionButton onClick={() => setRange({ ...range, end: Math.min(9999, range.end + 10) })}>
          Later years
        </MotionButton>
      )}
    </div>
  )
}
