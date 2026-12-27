import { ChevronRight, Plus } from 'lucide-react'
import { Button, Panel } from '../../design-system/primitives'
import { Tracking, type TrackingProps } from './TrackingPanel'
import { active, assessment } from './domain'
import { HealthIndicator, DependencyRow, ProjectProgress } from '../../design-system'
import { dependencies } from './review'
import { colors } from './colors'
export function ProjectDetail(props: TrackingProps) {
  const { item, items, open, create, today, edit } = props
  const { health, signals, complete, total, risks } = assessment(item, items, today)
  const color = active(item) ? colors[health] : colors.Completed
  return (
    <Panel className="dl-detail pane">
      <div className="line dl-top">
        <h2>Delivery health</h2>
        <HealthIndicator label={active(item) ? health : item.status} color={color} />
        <Button
          variant="pill"
          className="end"
          onClick={() => create('risk', { projectId: item.id, category: 'Risk', health: 'Medium' })}
        >
          <Plus />
          Add risk
        </Button>
      </div>
      {!!total && (
        <ProjectProgress
          projects={[{ id: item.id, label: 'Tasks completed', completed: complete, total, color }]}
        />
      )}
      <div className="dl-reasons">
        {signals.length ? (
          signals.map(({ subject, reason, level }) => (
            <Button
              key={subject.id + reason}
              className="line"
              data-record-link={subject.id === item.id ? undefined : subject.id}
              onClick={() => (subject.id === item.id ? edit(item) : open(subject))}
            >
              <span style={{ color: colors[level] }}>{reason}</span>
              <span className="clip">{subject.title}</span>
              <ChevronRight className="end" />
            </Button>
          ))
        ) : (
          <small>
            {active(item)
              ? risks.length
                ? 'Only low-severity risks remain.'
                : 'No open risks or overdue work.'
              : 'Project closed'}
          </small>
        )}
      </div>
      <div>
        {dependencies(item, items).map((link) => (
          <DependencyRow
            key={link.id}
            direction={link.direction}
            title={link.record.title}
            onOpen={() => open(link.record)}
          />
        ))}
      </div>
      <Tracking {...props} />
    </Panel>
  )
}
