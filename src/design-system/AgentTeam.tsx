// Card and activity lanes adapted from Illos Agent Team (Illos-LICENSE.txt).
import { useEffect, type ReactNode } from 'react'
import { UsersRound } from 'lucide-react'
import { motion } from 'motion/react'
import { useControlMotion } from './motion'
import { Button, Collapse, Panel } from './primitives'
import { TeamLane, useLanePaused, type LaneState } from './TeamLane'
import './run-trace.css'
import './agent-team.css'

export type TeamAgent = {
  id: string
  name: string
  task: string
  state: LaneState
  step: number
  total: number
  rowAction?: { label: string; onClick: () => void }
  action?: ReactNode
  detail?: ReactNode
}

type Props = {
  title: string
  context: string
  agents: TeamAgent[]
  composer?: boolean
  activity?: boolean
  paused?: boolean
  highlighted?: string
  onHighlight?: (id?: string) => void
}

export function AgentTeam({
  title,
  context,
  agents,
  composer,
  activity = composer,
  paused,
  highlighted,
  onHighlight,
}: Props) {
  useEffect(() => () => onHighlight?.(undefined), [onHighlight])
  const { reduced, update } = useControlMotion()
  const still = useLanePaused(paused, reduced)
  const count = (state: TeamAgent['state']) => agents.filter((a) => a.state === state).length
  const waiting = count('waiting')
  const working = count('working')
  const done = count('done')
  const stopped = count('stopped')
  const errors = count('error')
  const answer = errors
    ? errors === 1
      ? 'One agent failed'
      : errors + ' agents failed'
    : waiting
      ? waiting === 1
        ? 'One agent needs you'
        : waiting + ' agents need you'
      : working
        ? working === 1
          ? 'One agent at work'
          : working + ' agents at work'
        : stopped
          ? 'Work paused'
          : 'No active agents'
  const summary = [
    errors && waiting && waiting + ' waiting',
    (errors || waiting) && working && working + ' at work',
    done && done + ' done',
    stopped && stopped + ' stopped',
  ]
    .filter(Boolean)
    .join(', ')
  return (
    <Panel className="ds-team" aria-label={title}>
      {!composer && (
        <div className="ds-trace-head">
          <span>
            <UsersRound size={16} />
          </span>
          <div>
            <h3>{title}</h3>
            <small>{context}</small>
          </div>
        </div>
      )}
      <div className="ds-trace-body">
        {!composer && (
          <div className="ds-trace-answer" role="status">
            <div>
              <strong>{answer}</strong>
              {summary && <small>{summary}</small>}
            </div>
          </div>
        )}
        <ul>
          {agents.map(({ id, name, task, step, total, state, rowAction, action, detail }, i) => {
            const details = detail && <div className="ds-team-detail">{detail}</div>
            return (
              <motion.li
                {...update}
                key={id}
                data-state={state}
                data-highlighted={highlighted === id || undefined}
                onPointerEnter={() => onHighlight?.(id)}
                onPointerLeave={() => onHighlight?.()}
                onFocus={(event) => {
                  if (event.target.matches(':focus-visible')) onHighlight?.(id)
                }}
                onBlur={() => onHighlight?.()}
              >
                {rowAction && (
                  <Button className="ds-team-open" aria-label={rowAction.label} onClick={rowAction.onClick} />
                )}
                <div className="ds-team-row">
                  <div>
                    <b>{name}</b> {!composer && state === 'stopped' ? 'Stopped' : task}
                  </div>
                  {state === 'done' && !composer && <small>Done</small>}
                  {state === 'error' && <small>Error</small>}
                  {action}
                </div>
                <div
                  role="meter"
                  aria-label={name + ' · ' + task}
                  aria-valuemin={0}
                  aria-valuemax={total}
                  aria-valuenow={step}
                  aria-valuetext={
                    'Stage ' +
                    step +
                    ' of ' +
                    total +
                    (state === 'error' ? ' · Error' : state === 'done' ? ' · Done' : '')
                  }
                >
                  <TeamLane
                    fraction={activity ? undefined : step / total}
                    seed={i}
                    state={state}
                    paused={still}
                  />
                </div>
                {activity && !still ? (
                  <Collapse open={!!detail} duration={0.24}>
                    {details}
                  </Collapse>
                ) : (
                  details
                )}
              </motion.li>
            )
          })}
        </ul>
      </div>
    </Panel>
  )
}
