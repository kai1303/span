// Card layout, interaction and timing bars adapted from Illos AgentRunTrace (Illos-LICENSE.txt).
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowUpRight, Play, Route, Square } from 'lucide-react'
import { motion } from 'motion/react'
import { useControlMotion } from './motion'
import { Button } from './primitives'
import { AgentWorkshop, type Station } from './AgentWorkshop'
import { TeamLane, type LaneState } from './TeamLane'
import './run-trace.css'

export type TraceStep = {
  name: string
  station: Station
  state: 'complete' | 'working' | 'waiting' | 'blocked' | 'upcoming' | 'outdated' | 'current'
}

export type TraceVisit = {
  id: string
  name: string
  station: Station
  state: string
  output: string
  failed?: boolean
  running?: boolean
  result?: 'pass' | 'fail' | 'pending'
  segments: { start: number; ms: number }[]
}

type CardProps = {
  compact?: false
  steps: TraceVisit[]
  current: string
  currentFigure?: ReactNode
  title?: string
  summary: string
  context: string
  tokens?: number | null
  open?: (id: string) => void
  paused?: boolean
}
type LaneProps = { compact: true; steps: TraceStep[]; paused?: boolean }
type ActivityProps = { compact: true; activity: LaneState; seed: number; paused: boolean }
type Props = LaneProps | ActivityProps | CardProps

export function RunTrace(props: Props) {
  if (!props.compact) return <RunCard {...props} />
  return 'activity' in props ? (
    <TeamLane state={props.activity} seed={props.seed} paused={props.paused} />
  ) : (
    <RunLane {...props} />
  )
}

// The five segments represent stages, never a time estimate or a percentage.
function RunLane({ steps, paused }: LaneProps) {
  const { reduced } = useControlMotion()
  const still = paused || reduced
  const complete = steps.at(-1)?.state === 'complete'
  // Seed from the mounted row so opening history or resuming never replays a finish.
  const wasComplete = useRef(complete)
  const [finishing, setFinishing] = useState(false)
  useEffect(() => {
    setFinishing(complete && !wasComplete.current && !still)
    wasComplete.current = complete
  }, [complete, still])
  const sweep = finishing && complete && !still
  return (
    <span
      className="ds-run-lane"
      aria-hidden
      data-finishing={sweep || undefined}
      onAnimationEnd={() => setFinishing(false)}
    >
      {steps.map(({ name, state }, index) => (
        <span key={name} data-phase={state}>
          {!still && state === 'working' && (
            <motion.i
              animate={{ x: ['-100%', '280%'] }}
              transition={{ duration: 1.8, repeat: Infinity, ease: 'linear' }}
            />
          )}
          {sweep && (
            <motion.i
              initial={{ x: '-100%' }}
              animate={{ x: '100%' }}
              transition={{ duration: 0.2, delay: index * 0.1, ease: 'linear' }}
            />
          )}
        </span>
      ))}
    </span>
  )
}

function duration(ms: number) {
  if (ms >= 3600000) return (ms / 3600000).toFixed(1) + ' h'
  if (ms >= 60000) return (ms / 60000).toFixed(1) + ' m'
  if (ms && ms < 100) return ms + ' ms'
  return (ms / 1000).toFixed(1) + ' s'
}

function elapsed(step: TraceVisit) {
  if (step.running) return 'Live'
  if (!step.segments.length) return '—'
  return duration(step.segments.reduce((sum, segment) => sum + segment.ms, 0))
}

function RunCard({
  steps,
  current,
  currentFigure,
  title,
  summary,
  context,
  tokens,
  open,
  paused,
}: CardProps) {
  const [picked, pick] = useState<string>()
  const [replay, play] = useState<number>()
  const { reduced, update } = useControlMotion()
  const selected = replay === undefined ? steps.find((s) => s.id === picked) : steps[replay]
  const active = selected ?? steps.find((s) => s.id === current) ?? steps.at(-1)
  useEffect(() => {
    if (replay === undefined) return
    const timer = window.setTimeout(() => play(replay + 1 < steps.length ? replay + 1 : undefined), 1300)
    return () => window.clearTimeout(timer)
  }, [replay, steps.length])
  function select(id?: string) {
    play(undefined)
    pick(id)
  }
  if (!active) return null
  const segments = steps.flatMap((s) => s.segments)
  const start = segments.length ? Math.min(...segments.map((s) => s.start)) : 0
  const total = Math.max(0, ...segments.map((s) => s.start + s.ms - start))
  const timing = steps.every((s) => s.segments.length && !s.running) ? duration(total) : undefined
  const detail = selected
    ? [
        selected.name,
        selected.state,
        selected.segments.length && !selected.running ? elapsed(selected) : undefined,
      ]
    : [context, timing, tokens != null && tokens.toLocaleString() + ' tokens']
  return (
    <div className="ds-run-trace" role="group" aria-label="Run stages">
      {title && (
        <div className="ds-trace-head">
          <span>
            <Route />
          </span>
          <div>
            <h3>Agent run</h3>
            <small className="clip" title={title}>
              {title}
            </small>
          </div>
          <Button
            variant="quiet"
            onClick={() => {
              pick(undefined)
              play(replay === undefined ? 0 : undefined)
            }}
          >
            {replay === undefined ? (
              <>
                <Play /> Replay
              </>
            ) : (
              <>
                <Square /> Stop
              </>
            )}
          </Button>
        </div>
      )}
      <div className="ds-trace-body">
        <div className="ds-trace-answer">
          <div role="status">
            <motion.div key={selected?.id ?? 'overview'} {...update}>
              <strong title={selected?.output ?? summary}>{selected?.output ?? summary}</strong>
              <small>{detail.filter(Boolean).join(' · ')}</small>
            </motion.div>
          </div>
          {open && (
            <Button variant="quiet" aria-label={'Open ' + active.name} onClick={() => open(active.id)}>
              <ArrowUpRight />
            </Button>
          )}
        </div>
        {active.id === current && currentFigure ? (
          currentFigure
        ) : (
          <AgentWorkshop
            at={active.station}
            result={active.result ?? (active.failed ? 'fail' : 'pending')}
            instant={reduced || !!paused}
            available={steps.map((s) => s.station)}
            select={(station) => select(steps.filter((s) => s.station === station).at(-1)?.id)}
          />
        )}
        <ul
          aria-label="Steps"
          onKeyDown={(event) => {
            const by = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0
            if (!by) return
            event.preventDefault()
            const rows = Array.from(event.currentTarget.querySelectorAll('button'))
            const index = rows.indexOf(event.target as HTMLButtonElement)
            rows[index + by]?.focus()
          }}
        >
          {steps.map((step) => {
            const on = selected?.id === step.id
            return (
              <li key={step.id}>
                <Button
                  aria-label={step.name + ', ' + step.state}
                  aria-description={elapsed(step)}
                  aria-pressed={on}
                  data-failed={!!step.failed}
                  onClick={() => select(on && replay === undefined ? undefined : step.id)}
                >
                  <span className="clip">{step.name}</span>
                  <span aria-hidden className="ds-trace-track">
                    {step.segments.map(({ start: at, ms }, i) => (
                      <i
                        key={i}
                        style={{
                          left: 'min(calc(100% - 6px), ' + ((at - start) / (total || 1)) * 100 + '%)',
                          width: (ms / (total || 1)) * 100 + '%',
                        }}
                      />
                    ))}
                  </span>
                  <span>{elapsed(step)}</span>
                </Button>
              </li>
            )
          })}
        </ul>
      </div>
    </div>
  )
}
