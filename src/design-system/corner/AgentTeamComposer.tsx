import { useId, useState } from 'react'
import { ArrowLeft, ChevronDown, ChevronRight, ChevronUp } from 'lucide-react'
import { AgentTeam, type TeamAgent } from '../AgentTeam'
import { Button, Collapse } from '../primitives'
import './team-composer.css'

const labels = {
  error: 'Error',
  waiting: 'Needs input',
  working: 'Running',
  stopped: 'Paused',
  done: 'Done',
}

type Props = {
  agents: (Omit<TeamAgent, 'action' | 'rowAction'> & { draft?: boolean })[]
  selected?: string
  paused?: boolean
  open: (id: string) => void
  back: () => void
  defaultExpanded?: boolean
}

export function AgentTeamComposer({ agents, selected, paused, open, back, defaultExpanded }: Props) {
  const [expandedChoice, expand] = useState<boolean>()
  const expanded = expandedChoice ?? !!defaultExpanded
  const list = useId()
  const bands = (Object.keys(labels) as TeamAgent['state'][]).map((state) => {
    const count = agents.filter((a) => a.state === state).length
    const label =
      state === 'error'
        ? count === 1
          ? 'error'
          : 'errors'
        : state === 'waiting'
          ? count === 1
            ? 'needs you'
            : 'need you'
          : labels[state].toLowerCase()
    return { state, count, text: count + ' ' + label }
  })
  const groups = bands.filter(({ count }) => count > 0)
  if (!agents.length && !selected) return null
  return (
    <div className="team-extension" data-paused={paused || undefined}>
      <div className="team-summary">
        <Button
          variant="quiet"
          className="team-toggle"
          aria-describedby={list + '-status'}
          aria-expanded={expanded}
          aria-controls={list}
          onClick={() => expand(!expanded)}
        >
          <span className="mini" aria-hidden>
            {bands.map(({ state, count }) => (
              <i
                key={state}
                data-status={state}
                data-empty={!count || undefined}
                style={{ flexGrow: count }}
              />
            ))}
          </span>
          <strong>
            {agents.length} {agents.length === 1 ? 'agent' : 'agents'}
          </strong>
          <small role="status" id={list + '-status'}>
            {groups.map(({ state, text }, i) => (
              <span key={state}>
                {i > 0 && ' · '}
                <span data-status={state}>{text}</span>
              </span>
            ))}
          </small>
          {expanded ? <ChevronDown /> : <ChevronUp />}
        </Button>
        {selected && expanded && (
          <Button variant="quiet" className="team-back" onClick={back}>
            <ArrowLeft />
            Team chat
          </Button>
        )}
      </div>
      <div id={list}>
        <Collapse open={expanded} duration={0.2}>
          <div className="team-scroll">
            <AgentTeam
              composer
              paused={paused}
              title="Team conversations"
              context=""
              highlighted={selected}
              agents={agents.map((agent) => {
                const { id, name, task, state, draft } = agent
                const current = id === selected
                return {
                  ...agent,
                  rowAction: {
                    label: [
                      current ? 'Current chat' : 'Open chat',
                      name,
                      task,
                      labels[state],
                      !current && draft && 'Draft',
                    ]
                      .filter(Boolean)
                      .join(' · '),
                    onClick: () => open(id),
                  },
                  action: (
                    <>
                      {!current && draft && <small className="draft">Draft</small>}
                      {state !== 'error' && <small data-status={state}>{labels[state]}</small>}
                      {!current && <ChevronRight size={13} aria-hidden />}
                    </>
                  ),
                  detail:
                    current || state === 'error' || (!selected && state === 'waiting')
                      ? agent.detail
                      : undefined,
                }
              })}
            />
          </div>
        </Collapse>
      </div>
    </div>
  )
}
