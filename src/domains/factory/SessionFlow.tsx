import { useMemo, useState, type ComponentProps } from 'react'
import { MessageSquare } from 'lucide-react'
import { Button } from '../../design-system'
import { FactoryTeam } from './FactoryTeam'
import { RadialMap } from '../../design-system/RadialMap'
import type { useSessionFlow } from './useSessionFlow'
import { nextAction, sessionAge, stages, ticketLabel } from './model'

const stageNames = stages.map((s) => s.name)

type Props = {
  team?: ComponentProps<typeof FactoryTeam>
  flowData: ReturnType<typeof useSessionFlow>
  openSession: (id: string) => void
  now: number
  showAll?: () => void
  paused: boolean
}

export function SessionFlow({ flowData, openSession, now, showAll, paused, team }: Props) {
  const [hovered, highlight] = useState<string>()
  const active = team?.agents.find((a) => a.id === hovered)?.id
  const { nodes, links, visits } = flowData
  const empty = !nodes.length
  const transfers = useMemo(() => ({ stages, paused, progressRing: !empty }), [paused, empty])
  const attention = useMemo(() => {
    const actions = new Map<string, string>()
    for (const visit of visits) {
      const action = visit.current && nextAction(visit.run)
      if (action) actions.set(visit.id, action)
    }
    return actions
  }, [visits])
  return (
    <div className="kg-content sf-flow">
      <div className="kg-main sf-map" inert={empty}>
        <RadialMap
          key={showAll ? 'filtered' : 'sessions'}
          label="Session flow"
          onInspect={openSession}
          highlightedVisit={flowData.fromList ?? active}
          onHighlight={flowData.highlightMap}
          nodeActions={(id) => [
            { label: 'Open agent session', icon: <MessageSquare />, run: () => openSession(id) },
          ]}
          attention={attention}
          nodes={nodes}
          links={links}
          transfers={transfers}
          renderHint={(id) => {
            const point = visits.find((v) => v.id === id)
            if (!point) return null
            const { run, stage } = point
            return (
              <div className="sf-hint">
                <strong>{run.title}</strong>
                <span>
                  {ticketLabel(run.task)} · {stage.name}
                  {point.caption && ' · ' + point.caption}
                </span>
                <span>
                  {nextAction(run) ?? point.status} · {sessionAge(run.created, now)}
                </span>
              </div>
            )
          }}
        />
      </div>
      {team && <FactoryTeam {...team} onHighlight={highlight} highlighted={flowData.fromMap ?? active} />}
      {empty && showAll && (
        <div className="sf-empty" role="group" aria-label={'No sessions · ' + stageNames.join(', ')}>
          <small>No matching sessions</small>
          <Button variant="pill" onClick={showAll}>
            Show all sessions
          </Button>
        </div>
      )}
    </div>
  )
}
