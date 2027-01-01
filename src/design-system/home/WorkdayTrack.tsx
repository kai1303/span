import { useLayoutEffect, useRef, useState } from 'react'
import { motion } from 'motion/react'
import { Plus } from 'lucide-react'
import { useControlMotion } from '../motion'
import { MotionButton } from '../primitives'
import type { NextUpProps } from './NextUpCalendar'
import type { planWorkday, WorkdaySlot } from './planner'
import { workdayLayout } from './workdayLayout'
import { clock, duration } from './schedule'
import { slotTone, WorkdayHeader, WorkdaySummary } from './WorkdayDetails'
import './workday.css'

const minLabelSpacing = 40

type Props = Pick<NextUpProps, 'now' | 'focus' | 'onSelect' | 'eventProps' | 'onReset'> & {
  plan: ReturnType<typeof planWorkday>
  shortestTask?: number
  onPlan: (end: number) => void
  resolving: boolean
  onConflict: () => void
}

function accessibleName(slot: WorkdaySlot) {
  const range = clock(slot.start) + ' – ' + clock(slot.end)
  const time = duration(slot.minutes)
  if (!slot.meeting)
    return 'Plan focus time from ' + clock(slot.start) + ' to ' + clock(slot.end) + ', ' + time + ' free'
  return [slot.meeting.title, range, time, slot.overlap && duration(slot.overlap) + ' overlap']
    .filter(Boolean)
    .join(' · ')
}

export function WorkdayTrack({
  plan,
  now,
  focus,
  onSelect,
  eventProps,
  onReset,
  shortestTask,
  onPlan,
  resolving,
  onConflict,
}: Props) {
  const { start, end } = plan
  const { transition, reduced } = useControlMotion()
  const [pointer, hover] = useState<string>()
  const [keyboard, highlight] = useState<string>()
  const { height, slots } = workdayLayout(plan, shortestTask)
  const active = slots.find((slot) => slot.key === (pointer ?? keyboard))
  const percent = (ms: number) => (100 * ms) / (end - start) + '%'
  const current = now.getTime()
  const onTrack = current >= start && current < end
  const ruler = useRef<HTMLDivElement>(null)
  const [rulerWidth, setRulerWidth] = useState(0)
  useLayoutEffect(() => {
    const element = ruler.current!
    const measure = () => setRulerWidth(element.clientWidth)
    const observer = new ResizeObserver(measure)
    measure()
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  return (
    <div className="nu-overview">
      <WorkdayHeader {...{ now, active, focus, onReset }} showTime={!onTrack} />
      <motion.div
        ref={ruler}
        className="nu-ruler"
        initial={false}
        animate={{ height }}
        transition={transition}
      >
        {Array.from({ length: 9 }, (_, i) => {
          const tick = start + ((end - start) * i) / 8
          const distance = (Math.abs(tick - current) * rulerWidth) / (end - start)
          return (
            <span aria-hidden key={i} className="nu-tick" style={{ left: i * 12.5 + '%' }}>
              {(!onTrack || distance >= minLabelSpacing) && <time>{clock(tick)}</time>}
            </span>
          )
        })}
        {slots.map((slot) => {
          const { key, meeting, barHeight } = slot
          const left = Math.max(start, slot.start)
          const width = Math.min(end, slot.end) - left
          const selected = slot === active
          const linked = !!active && active.start < slot.end && slot.start < active.end
          const events = meeting && eventProps?.(meeting.id)
          return (
            <MotionButton
              key={key}
              {...events}
              className={meeting ? 'nu-booking' : 'nu-gap'}
              data-tone={slotTone(slot, focus)}
              aria-label={accessibleName(slot)}
              aria-disabled={meeting && !onSelect ? true : undefined}
              style={{ left: percent(left - start), width: percent(width) }}
              initial={false}
              animate={{ top: slot.top, height: slot.height }}
              transition={transition}
              onHoverStart={() => hover(key)}
              onHoverEnd={() => hover(undefined)}
              onFocus={(e) => {
                events?.onFocus?.(e)
                if (e.currentTarget.matches(':focus-visible')) {
                  hover(undefined)
                  highlight(key)
                }
              }}
              onBlur={(e) => {
                events?.onBlur?.(e)
                highlight(undefined)
              }}
              onKeyDown={(e) => {
                events?.onKeyDown?.(e)
                if (e.key === 'Escape') {
                  highlight(undefined)
                  hover(undefined)
                }
              }}
              onClick={() => (meeting ? onSelect?.(meeting) : onPlan(slot.end))}
            >
              {meeting ? (
                <motion.span
                  className="nu-bar"
                  initial={false}
                  animate={{
                    height: reduced ? barHeight : barHeight + (selected ? 4 : linked ? 2 : 0),
                    opacity: selected ? 1 : linked ? 0.9 : slot.end <= current ? 0.38 : 0.65,
                  }}
                  transition={transition}
                />
              ) : (
                <motion.span
                  className="nu-plan"
                  initial={false}
                  animate={{
                    height: barHeight,
                    opacity: selected ? 1 : 0,
                    scaleY: reduced || selected ? 1 : 0.75,
                  }}
                  transition={transition}
                >
                  <Plus aria-hidden />
                  <span>Plan focus time</span>
                </motion.span>
              )}
            </MotionButton>
          )
        })}
        {onTrack && (
          <span className="nu-now" style={{ left: percent(current - start) }}>
            <time>{clock(current)}</time>
          </span>
        )}
      </motion.div>
      <WorkdaySummary {...{ plan, resolving, onConflict }} />
    </div>
  )
}
