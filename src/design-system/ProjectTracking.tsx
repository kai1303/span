import { useSaveStatus } from './useSaveStatus'
import { useState } from 'react'
import { motion } from 'motion/react'
import { Diamond, CheckCircle2, Plus } from 'lucide-react'
import { MotionButton, ProgressBar, Button } from './primitives'
import { useControlMotion } from './motion'
import { HealthIndicator } from './HealthIndicator'
import './project-tracking.css'

export type Milestone = {
  id: string
  title: string
  target: string
  done: boolean
  completed?: number
  total?: number
}
export function MilestoneTracker({
  items,
  open,
  add,
  toggle,
  pending,
}: {
  items: Milestone[]
  open: (id: string) => void
  add: () => void
  toggle: (id: string) => void
  pending?: boolean
}) {
  const { interactive, reduced, transition } = useControlMotion()
  const count = items.filter((i) => i.done).length
  const saveStatus = useSaveStatus(!!pending)
  return (
    <div className="vx-miles" aria-busy={pending}>
      <div className="line vx-cap">
        Milestones{' '}
        <small>
          {count}/{items.length}
        </small>
        <small role="status">{saveStatus}</small>
        <Button className="end" variant="quiet" aria-label="Add milestone" onClick={add}>
          <Plus />
        </Button>
      </div>
      {items.length > 0 ? (
        <ProgressBar label="Completed milestones" value={(100 * count) / items.length} />
      ) : (
        <Button variant="quiet" onClick={add}>
          Add a milestone
        </Button>
      )}
      {items.map((m) => (
        <motion.div
          key={m.id}
          className="line vx-stone"
          layout={reduced ? false : 'position'}
          transition={transition}
          data-done={m.done}
        >
          <MotionButton
            {...interactive}
            variant="quiet"
            aria-label={'Complete ' + m.title}
            aria-pressed={m.done}
            disabled={pending}
            onClick={() => toggle(m.id)}
          >
            {m.done ? <CheckCircle2 /> : <Diamond />}
          </MotionButton>
          <MotionButton {...interactive} className="line" onClick={() => open(m.id)}>
            <span className="clip">{m.title}</span>
            {!!m.total && (
              <small>
                {m.completed}/{m.total}
              </small>
            )}
            <small className="end">{m.target || 'No target'}</small>
          </MotionButton>
        </motion.div>
      ))}
    </div>
  )
}

export type ProgressPoint = { date: string; scope: number; done: number }
export function ProjectProgressGraph({ points }: { points: ProgressPoint[] }) {
  const [hover, set] = useState<number>()
  const { reduced, transition } = useControlMotion()
  if (!points.length) return <small>No progress recorded</small>
  const current = points[hover ?? points.length - 1] ?? points.at(-1)!
  const max = Math.max(1, ...points.map((p) => Math.max(p.scope, p.done)))
  const first = Date.parse(points[0].date),
    duration = Date.parse(points.at(-1)!.date) - first
  const x = (i: number) => (duration ? ((Date.parse(points[i].date) - first) / duration) * 100 : 50)
  const y = (n: number) => 100 - (92 * n) / max
  return (
    <div className="vx-graph">
      <div className="line vx-cap">
        Progress <small className="end">{current.date}</small>
      </div>
      <div className="line vx-key" aria-live="polite">
        <span>Scope {current.scope}</span>
        <span>Completed {current.done}</span>
      </div>
      <div className="vx-plot" onPointerLeave={() => set(undefined)}>
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
          {['scope', 'done'].map((key, j) => (
            <motion.path
              key={key}
              fill="none"
              stroke={j ? 'var(--positive)' : 'var(--accent-icon)'}
              strokeWidth="1.8"
              vectorEffect="non-scaling-stroke"
              d={points.map((p, i) => (i ? 'L' : 'M') + x(i) + ' ' + y(j ? p.done : p.scope)).join(' ')}
              initial={reduced ? false : { pathLength: 0 }}
              animate={{ pathLength: 1 }}
              transition={transition}
            />
          ))}
        </svg>
        {points.map((p, i) => (
          <Button
            key={p.date}
            style={{ left: x(i) + '%' }}
            aria-label={p.date + ', ' + p.done + ' of ' + p.scope + ' completed'}
            data-focus={p === current}
            onPointerEnter={() => set(i)}
            onFocus={() => set(i)}
            onBlur={() => set(undefined)}
            onClick={() => set(i)}
          >
            <i style={{ top: y(p.scope) + '%' }} />
            <i style={{ top: y(p.done) + '%' }} />
          </Button>
        ))}
      </div>
      {points.length > 1 ? (
        <div className="line">
          <small>{points[0].date}</small>
          <small className="end">{points.at(-1)!.date}</small>
        </div>
      ) : (
        <small>Write a project update to record progress over time.</small>
      )}
    </div>
  )
}

export function HealthUpdateCard({
  text,
  date,
  health,
  color,
  progress,
}: {
  text: string
  date: string
  health?: string
  color?: string
  progress?: string
}) {
  const { reveal } = useControlMotion()
  return (
    <motion.article className="vx-update" {...reveal}>
      <div className="line">
        {health && <HealthIndicator label={health} color={color ?? 'var(--muted)'} />}
        <small className="end">{date}</small>
      </div>
      <div>{text}</div>
      {progress && <small>{progress}</small>}
    </motion.article>
  )
}
