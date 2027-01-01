import { ArrowUpRight, UsersRound } from 'lucide-react'
import { Button, Popover, Tooltip } from '../../design-system'
import { AgentTeam } from '../../design-system/AgentTeam'
import type { factoryTeam } from './team'

type Props = {
  agents: ReturnType<typeof factoryTeam>
  filtered: boolean
  graph?: boolean
  paused: boolean
  open: (id: string, section?: 'Changes') => void
}

export function FactoryTeamControl({
  expanded,
  toggle,
  ...props
}: Props & {
  expanded?: boolean
  toggle: () => void
}) {
  const requests = props.agents.filter((a) => a.state === 'waiting').length
  const trigger = (
    <>
      <UsersRound />
      <span>Agent team</span>
      {requests > 0 && <i aria-hidden="true" />}
    </>
  )
  const control = { className: 'quiet sf-team-toggle', 'aria-label': 'Agent team' }
  if (expanded !== undefined) {
    return (
      <Tooltip
        {...control}
        aria-pressed={expanded}
        hint={expanded ? 'Hide agent team' : 'Show agent team'}
        onClick={toggle}
      >
        {trigger}
      </Tooltip>
    )
  }
  return (
    <Popover
      label="Agent team"
      title={requests ? 'Agent team · ' + requests + ' waiting' : 'Agent team'}
      surface="sf-team-popover"
      className={control.className}
      trigger={trigger}
    >
      {(close) => (
        <FactoryTeam
          {...props}
          open={(id, section) => {
            close()
            props.open(id, section)
          }}
        />
      )}
    </Popover>
  )
}

export function FactoryTeam({
  agents,
  graph,
  filtered,
  paused,
  open,
  highlighted,
  onHighlight,
}: Props & {
  highlighted?: string
  onHighlight?: (id?: string) => void
}) {
  const context = filtered ? 'Matching sessions' : 'Current sessions'
  return (
    <AgentTeam
      title="Factory agents"
      activity={graph}
      context={context + ' · ' + (agents.length === 1 ? '1 agent' : agents.length + ' agents')}
      paused={paused}
      highlighted={highlighted}
      onHighlight={onHighlight}
      agents={agents.map((agent) => {
        const label = 'Open ' + agent.name + ' session for ' + agent.task
        return {
          ...agent,
          rowAction: {
            label: agent.label ? agent.label + ' for ' + agent.task : label,
            onClick: () => open(agent.id, agent.section),
          },
          action: agent.section ? (
            <Button variant="quiet" aria-label={label} onClick={() => open(agent.id)}>
              <ArrowUpRight size={15} />
            </Button>
          ) : (
            <ArrowUpRight size={14} aria-hidden="true" />
          ),
          detail: agent.prompt && <span>{agent.prompt}</span>,
        }
      })}
    />
  )
}
