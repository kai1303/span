import { TwoToneIcon } from '../../design-system/TwoToneIcon'
import { workspaceGlyphs } from '../../design-system/workspaceGlyphs'
import { useId, useMemo, useState } from 'react'
import { ChevronDown, ChevronRight, CornerDownRight, Pin } from 'lucide-react'
import { useRecordRows } from '../../collections/useRecordRows'
import { Button, Collapse, HealthIndicator, Initials, useControlMotion, Tooltip } from '../../design-system'
import type { RecordItem } from '../../workspace'
import { active } from './policy'
import { colors } from './colors'
import type { Review } from './review'
import { dayPosition, type Lane, type Plan } from './roadmap'
import { dateLabel, type Axis } from './roadmapAxis'
import { roadmapEvents, type RoadmapEvent } from './roadmapEvents'
import { Duration, Track } from './RoadmapTrack'

type Props = {
  row: Review
  lane?: Lane
  items: RecordItem[]
  axis: Axis
  plan: Plan
  today: string
  open: (item: RecordItem) => void
}

function EventRow({
  event,
  axis,
  plan,
  today,
  open,
}: { event: RoadmapEvent } & Pick<Props, 'axis' | 'plan' | 'today' | 'open'>) {
  const { record, label, date } = event
  const { interactiveRow } = useControlMotion()
  const left = dayPosition(plan, date)
  const outside = date && left === undefined
  const after = outside && Date.parse(date) > plan.to
  const overdue = record.target && record.target < today && active(record)
  const flip = left !== undefined && (left > 70 || (left > 26 && left < (axis.today ?? 0)))
  const due = date === today ? 'Today' : date ? dateLabel(date) : 'No date'
  const tone = overdue ? 'var(--negative)' : label === 'Blocked by' ? 'var(--warning)' : 'var(--muted)'
  return (
    <Tooltip
      {...interactiveRow}
      data-record-link={record.id}
      className="rm-grid rm-event"
      onClick={() => open(record)}
      hint={label + ' · ' + record.title + ' · ' + (date || due)}
    >
      <span className="rm-linked">
        <CornerDownRight />
        <span>
          <span className="clip">{record.title}</span>
          <small style={label === 'Blocked by' ? { color: 'var(--warning)' } : undefined}>
            {label}
            {overdue && <span style={{ color: tone }}> · Overdue</span>}
          </small>
        </span>
      </span>
      <Track axis={axis}>
        <span
          className="rm-point"
          data-flip={flip || undefined}
          data-outside={outside ? (after ? 'after' : 'before') : undefined}
          style={{ left: (left ?? 0) + '%', color: tone }}
        >
          {left !== undefined && <i />}
          <span>
            {outside && !after && '← '}
            {outside ? dateLabel(date) + ', ' + date.slice(0, 4) : due}
            {after && ' →'}
          </span>
        </span>
      </Track>
    </Tooltip>
  )
}

export function RoadmapRow({ row, items, lane, axis, open, plan, today }: Props) {
  const rowProps = useRecordRows()
  const { interactiveRow } = useControlMotion()
  const group = useId()
  const [expanded, toggle] = useState(row.blocked)
  const events = useMemo(() => roadmapEvents(row, items), [row, items])
  const { project, owner, total, complete } = row
  const health = active(project) ? row.health : 'Completed'
  const color = colors[health]
  const dates =
    project.start && project.target
      ? dateLabel(project.start) + ' – ' + dateLabel(project.target)
      : project.target
        ? 'Due ' + dateLabel(project.target)
        : project.start
          ? 'Starts ' + dateLabel(project.start)
          : ''
  const title =
    project.title + ' · ' + health + ' · ' + [project.start, project.target].filter(Boolean).join(' – ')
  return (
    <div className="rm-group">
      <div className="rm-project">
        {events.length > 0 && (
          <Button
            variant="quiet"
            className="rm-toggle"
            aria-expanded={expanded}
            aria-label={(expanded ? 'Collapse ' : 'Expand ') + project.title}
            aria-controls={expanded ? group : undefined}
            onClick={() => toggle(!expanded)}
          >
            {expanded ? <ChevronDown /> : <ChevronRight />}
          </Button>
        )}
        <Tooltip
          className="rm-grid rm-lane"
          {...interactiveRow}
          {...rowProps(project)}
          onClick={() => open(project)}
          hint={title}
          aria-label={[
            project.title,
            health,
            row.blocked && 'Blocked',
            owner?.title || 'Unassigned',
            dates,
            total ? complete + ' of ' + total + ' tasks completed' : 'No tasks',
          ]
            .filter(Boolean)
            .join(', ')}
        >
          <span className="rm-info">
            <span className="line">
              {project.pinned && <Pin />}
              <span className="clip">{project.title}</span>
              {!expanded && row.blocked && (
                <TwoToneIcon {...workspaceGlyphs.link} size="auto" className="rm-blocked" label="Blocked" />
              )}
              <HealthIndicator label={health} color={color} />
            </span>
            <span className="line rm-meta">
              {owner && <Initials name={owner.title} />}
              <span className="clip">{owner?.title || 'Unassigned'}</span>
              {dates && <span>{dates}</span>}
            </span>
          </span>
          {lane ? (
            <Track axis={axis}>
              <Duration {...{ lane, color, complete, total }} />
            </Track>
          ) : (
            <small>{project.status}</small>
          )}
        </Tooltip>
      </div>
      <Collapse open={expanded && events.length > 0} id={group}>
        {events.map((event) => (
          <EventRow key={event.id} {...{ event, axis, plan, today, open }} />
        ))}
      </Collapse>
    </div>
  )
}
