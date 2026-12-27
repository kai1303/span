import { useRecordRows } from '../../../collections/useRecordRows'
import { Box, Target } from 'lucide-react'
import { Button, ProgressBar } from '../../../design-system/primitives'
import { HealthIndicator } from '../../../design-system'
import { colors } from '../../delivery/colors'
import type { SummaryProps } from '../../contracts'
import { assessment, healthLevels } from '../../delivery/domain'
import { objectiveProgress } from '../../strategy/domain'
import { active } from '../domain'
import { Panel } from './Panel'

export function Delivery({ items, open, today, go, create }: SummaryProps) {
  const rowProps = useRecordRows()
  const projects = items
    .filter((i) => i.kind === 'project' && active(i))
    .map((i) => ({ item: i, ...assessment(i, items, today) }))
    .sort((a, b) => healthLevels.indexOf(b.health) - healthLevels.indexOf(a.health))
  return (
    <Panel
      title="Project health"
      icon={Box}
      count={projects.length}
      action="New project"
      empty="No active projects."
      onAdd={() => create('project')}
      onOpen={() => go('projects')}
    >
      {projects.map(({ item, health, signals, total, complete }) => (
        <Button key={item.id} className="eh-row" {...rowProps(item)} onClick={() => open(item)}>
          <span className="eh-main">
            <span className="clip">{item.title}</span>
            <small className="clip">
              {signals[0]?.reason ?? (total ? complete + ' of ' + total + ' tasks done' : 'No tasks linked')}
            </small>
          </span>
          <HealthIndicator label={health} color={colors[health]} />
        </Button>
      ))}
    </Panel>
  )
}

export function Goals({ items, open, go, create }: SummaryProps) {
  const rowProps = useRecordRows()
  const objectives = items.filter((i) => i.kind === 'objective' && active(i))
  return (
    <Panel
      title="Objective progress"
      icon={Target}
      count={objectives.length}
      action="New objective"
      empty="No active objectives."
      onAdd={() => create('objective')}
      onOpen={() => go('objectives')}
    >
      {objectives.map((o) => {
        const progress = objectiveProgress(o)
        return (
          <Button key={o.id} className="eh-row" {...rowProps(o)} onClick={() => open(o)}>
            <span className="eh-main">
              <span className="clip">{o.title}</span>
              {progress == null ? (
                <small>Set a baseline and target</small>
              ) : (
                <ProgressBar className="eh-meter" value={progress} label={o.title} />
              )}
            </span>
            {progress != null && <small>{progress}%</small>}
          </Button>
        )
      })}
    </Panel>
  )
}
