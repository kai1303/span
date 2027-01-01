import { useRef, useState } from 'react'
import { motion } from 'motion/react'
import { ArrowLeft, ArrowUpRight, Route } from 'lucide-react'
import {
  Button,
  ContextMenu,
  type ContextTarget,
  useControlMotion,
  useSelectionMotion,
} from '../../design-system'
import { RunTrace } from '../../design-system/RunTrace'
import { AgentApproval } from '../../design-system/AgentApproval'
import { reviewChat } from './reviewChat'
import { useLanePaused } from '../../design-system/TeamLane'
import { traceVisit } from './runTrace'
import { sessionActivity } from './team'
import { date, prTarget, runStatus, shortName, ticketLabel, type Visit } from './model'
import { measuredRunTokens } from './usage'
import { example } from '../workspace/repository'
import { sampleTraceTiming } from './example'
import './run-explorer.css'

type Props = {
  sessions: Visit[]
  visits: Visit[]
  opened?: string
  paused: boolean
  open: (id: string, section?: 'Changes') => void
}

export function RunExplorer({ sessions, visits, opened, paused, open }: Props) {
  const [inspected, inspect] = useState<string>()
  const [hovered, hover] = useState<string>()
  const [menu, showMenu] = useState<ContextTarget & { runId: string; trigger: HTMLButtonElement }>()
  const target = menu && sessions.find((v) => v.run.id === menu.runId)
  const highlight = useSelectionMotion()
  const { update, reduced } = useControlMotion()
  const still = useLanePaused(paused, reduced)
  const grouped = new Map<string, Visit[]>()
  for (const visit of visits) {
    const group = grouped.get(visit.run.id)
    if (group) group.push(visit)
    else grouped.set(visit.run.id, [visit])
  }
  const selected = sessions.find((v) => v.run.id === inspected)
  const current = selected ?? sessions.find((v) => v.id === opened) ?? sessions[0]
  const trigger = useRef<HTMLButtonElement>(null)
  const back = useRef<HTMLButtonElement>(null)
  function showTrace(runId: string, row: HTMLButtonElement) {
    trigger.current = row
    inspect(runId)
    requestAnimationFrame(() => back.current?.focus())
  }
  function showSessions() {
    inspect(undefined)
    requestAnimationFrame(() => trigger.current?.focus())
  }
  return (
    <motion.div className="kg-main sf-explorer" {...update} data-inspecting={!!selected}>
      <motion.div className="kg-explorer" layoutScroll onPointerLeave={() => hover(undefined)}>
        {sessions.map(({ run, slot }) => (
          <div key={run.id} className="sf-session-row" data-inspected={current.run.id === run.id}>
            <Button
              className="kg-row"
              onPointerEnter={(event) => {
                if (event.pointerType !== 'touch') hover(run.id)
              }}
              onClick={(event) => showTrace(run.id, event.currentTarget)}
              aria-keyshortcuts="Shift+F10"
              onContextMenu={(event) => {
                event.preventDefault()
                showMenu({ runId: run.id, trigger: event.currentTarget, x: event.clientX, y: event.clientY })
              }}
              onKeyDown={(event) => {
                if (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) return
                event.preventDefault()
                const box = event.currentTarget.getBoundingClientRect()
                showMenu({ runId: run.id, trigger: event.currentTarget, x: box.left, y: box.bottom })
              }}
              aria-pressed={current.run.id === run.id}
            >
              {hovered === run.id && <motion.span {...highlight} className="sf-row-highlight" />}
              <span className="line">
                <span className="clip">{run.title}</span>
                <small className="end clip">{ticketLabel(run.task)}</small>
              </span>
              <RunTrace compact seed={slot} activity={sessionActivity(run)} paused={still} />
              <span className="line">
                <small className="clip">{runStatus(run)}</small>
                <small className="end">{date(run.created)}</small>
              </span>
            </Button>
          </div>
        ))}
      </motion.div>
      {menu && target && (
        <ContextMenu
          target={menu}
          label={'Actions for ' + target.run.title}
          options={[
            { value: 'open', label: 'Open session', icon: <ArrowUpRight /> },
            { value: 'trace', label: 'Show run trace', icon: <Route /> },
          ]}
          onClose={() => showMenu(undefined)}
          onSelect={(action) => {
            if (action === 'open') open(target.id)
            else showTrace(menu.runId, menu.trigger)
          }}
        />
      )}
      <Button ref={back} className="sf-back-sessions" variant="quiet" onClick={showSessions}>
        <ArrowLeft /> Sessions
      </Button>
      <RunHistory
        key={current.run.id}
        current={current}
        visits={grouped.get(current.run.id)!}
        open={open}
        paused={paused}
      />
    </motion.div>
  )
}

function RunHistory({
  current,
  visits,
  open,
  paused,
}: Pick<Props, 'visits' | 'open' | 'paused'> & { current: Visit }) {
  const { run } = current
  const review = current.index === 3 && !run.error ? reviewChat(current) : undefined
  const target = prTarget(run)
  const steps = visits.map((visit) => {
    const step = traceVisit(visit)
    if (example && !run.turns?.length && !step.running) step.segments = [sampleTraceTiming(visit.index)]
    return step
  })
  return (
    <div className="sf-run-summary">
      <RunTrace
        current={current.id}
        currentFigure={
          review?.ready && (
            <AgentApproval
              paused={paused}
              facts={[
                ['Branch', 'span/' + run.id],
                ['Checks', review.detail],
                ['Delivery', target ? target.github + ' → ' + target.baseBranch : 'Local only'],
              ]}
            >
              <Button variant="pill" onClick={() => open(current.id, 'Changes')}>
                Review patch <ArrowUpRight />
              </Button>
            </AgentApproval>
          )
        }
        steps={steps}
        open={open}
        paused={paused}
        summary={
          run.error || (run.stage === 'approved' && run.branch ? 'Local branch created' : runStatus(run))
        }
        context={shortName(run.path) + ' · ' + ticketLabel(run.task)}
        tokens={measuredRunTokens(run)}
      />
    </div>
  )
}
