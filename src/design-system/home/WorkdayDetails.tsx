import { motion } from 'motion/react'
import { TriangleAlert } from 'lucide-react'
import { useControlMotion } from '../motion'
import { Button, MotionButton } from '../primitives'
import type { NextUpProps } from './NextUpCalendar'
import type { planWorkday, WorkdaySlot } from './planner'
import { clock, duration } from './schedule'

export function slotTone(slot: WorkdaySlot, focus: NextUpProps['focus']) {
  if (slot.meeting && slot.meeting === focus) return 'focus'
  return slot.overlap && slot.lane ? 'conflict' : slot.meeting?.tone
}

type HeaderProps = Pick<NextUpProps, 'now' | 'onReset' | 'focus'> & {
  active?: WorkdaySlot
  showTime: boolean
}

export function WorkdayHeader({ now, active, focus, onReset, showTime }: HeaderProps) {
  const { reveal } = useControlMotion()
  return (
    <div className="nu-head">
      <div className="nu-readout" data-active={!!active}>
        <div className="nu-date">
          <h2>{now.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' })}</h2>
          {showTime && <time>{clock(now.getTime())}</time>}
        </div>
        {active && (
          <motion.div
            key={active.key}
            {...reveal}
            aria-hidden
            className="nu-inspect"
            data-tone={slotTone(active, focus)}
          >
            <strong className="clip">{active.meeting?.title ?? 'Plan focus time'}</strong>
            <span>
              {clock(active.start)} – {clock(active.end)}
            </span>
            <span>· {duration(active.minutes)}</span>
            {active.overlap && <span className="nu-warning">{duration(active.overlap)} overlap</span>}
          </motion.div>
        )}
      </div>
      {onReset && (
        <Button variant="quiet" onClick={onReset}>
          Reset sample
        </Button>
      )}
    </div>
  )
}

type SummaryProps = {
  plan: ReturnType<typeof planWorkday>
  resolving: boolean
  onConflict: () => void
}

export function WorkdaySummary({ plan, resolving, onConflict }: SummaryProps) {
  const { interactive } = useControlMotion()
  return (
    <div className="nu-summary" aria-live="polite">
      <span>
        <strong>{duration(plan.meetingMinutes)}</strong> meetings
      </span>
      <span>
        <strong>{duration(plan.focusMinutes)}</strong> focus
      </span>
      <span>
        <strong>{duration(plan.freeMinutes)}</strong> free
      </span>
      {plan.overlap > 0 && (
        <MotionButton {...interactive} className="nu-warning" aria-expanded={resolving} onClick={onConflict}>
          <TriangleAlert aria-hidden /> {duration(plan.overlap)} overlap
        </MotionButton>
      )}
    </div>
  )
}
