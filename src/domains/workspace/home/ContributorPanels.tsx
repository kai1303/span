import { Box, CircleCheck, Handshake } from 'lucide-react'
import { useRecordRows } from '../../../collections/useRecordRows'
import { dateKey } from '../../../design-system/dates'
import { Button, ProgressBar } from '../../../design-system/primitives'
import type { SummaryProps } from '../../contracts'
import type { ContributorWork } from '../contributor'
import { Panel, dayLabel } from './Panel'

type Props = SummaryProps & { work: ContributorWork }

export function ContributorPanels({ items, open, go, create, today, work }: Props) {
  const rowProps = useRecordRows()
  const labels = new Map(items.map((r) => [r.id, r.title]))
  return (
    <div className="eh-panels">
      <Panel
        title="My projects"
        icon={Box}
        count={work.projects.length}
        empty="No active projects."
        onOpen={() => go('projects')}
        action="New project"
        onAdd={() => create('project')}
      >
        {work.projects.map(({ project, done, total }) => (
          <Button key={project.id} className="eh-row" {...rowProps(project)} onClick={() => open(project)}>
            <span className="eh-main">
              <span className="clip">{project.title}</span>
              <small>{total ? total - done + ' open' : 'No tasks yet'}</small>
            </span>
            {total > 0 && (
              <span className="ic-project-progress">
                <small>
                  {done} of {total} done
                </small>
                <ProgressBar label={project.title + ' task progress'} value={(100 * done) / total} />
              </span>
            )}
          </Button>
        ))}
      </Panel>
      <Panel
        title="Commitments"
        icon={Handshake}
        count={work.commitments.length}
        empty="No outstanding commitments."
        onOpen={() => go('commitments')}
        action="New commitment"
        onAdd={() => create('commitment')}
      >
        {work.commitments.map((r) => (
          <Button key={r.id} className="eh-row" {...rowProps(r)} onClick={() => open(r)}>
            <span className="eh-main">
              <span className="clip">{r.title}</span>
              <small className="clip">{labels.get(r.projectId) || r.status}</small>
            </span>
            {r.target && <small>{r.target < today ? 'Overdue' : dayLabel(r.target, today)}</small>}
          </Button>
        ))}
      </Panel>
      <Panel
        title="Completed · Last 7 days"
        icon={CircleCheck}
        count={work.completed.length}
        empty="No tasks completed in the last 7 days."
        onOpen={() => go('tasks')}
      >
        {work.completed.map((r) => (
          <Button key={r.id} className="eh-row" {...rowProps(r)} onClick={() => open(r)}>
            <span className="eh-main">
              <span className="clip">{r.title}</span>
              <small className="clip">{labels.get(r.projectId)}</small>
            </span>
            <small>{dayLabel(dateKey(new Date(r.completedAt!)), today)}</small>
          </Button>
        ))}
      </Panel>
    </div>
  )
}
