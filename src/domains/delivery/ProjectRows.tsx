import { motion } from 'motion/react'
import { PanelRight, Pin } from 'lucide-react'
import { useRecordRows } from '../../collections/useRecordRows'
import { shortDate } from '../../collections/labels'
import {
  ProjectIcon,
  ProjectHoverCard,
  HealthIndicator,
  Status,
  useControlMotion,
  Tooltip,
} from '../../design-system'
import { Initials, MotionButton, ProgressBar } from '../../design-system/primitives'
import { rowPriority } from '../../design-system/priorityOptions'
import type { RecordItem } from '../../workspace'
import { colors } from './colors'
import { active } from './domain'
import type { Review } from './review'
import './project-rows.css'

export function ReviewHealth({ row }: { row: Review }) {
  const { project } = row
  return active(project) ? (
    <HealthIndicator label={row.health} color={colors[row.health]} />
  ) : (
    <small>{project.status}</small>
  )
}

function Progress({ row }: { row: Review }) {
  if (!row.total) return <small className="pr-value">No tasks</small>
  const percent = Math.round((row.complete / row.total) * 100)
  const label = row.complete + ' of ' + row.total + ' tasks completed'
  return (
    <span className="pr-value" title={label}>
      <span>
        <small>
          {row.complete}/{row.total} {row.total === 1 ? 'task' : 'tasks'}
        </small>
        {percent}%
      </span>
      <ProgressBar label={label} value={percent} />
    </span>
  )
}

type Props = {
  visible: Review[]
  open?: (item: RecordItem) => void
  change?: (item: RecordItem) => void
  saving: boolean
  selected?: string
  editing: boolean
  today: string
  group: string
  review: (id: string, trigger: HTMLButtonElement) => void
}

export function ProjectRows({
  visible,
  open,
  change,
  saving,
  selected,
  editing,
  today,
  group,
  review,
}: Props) {
  const rowProps = useRecordRows()
  const { reduced, transition, interactive, interactiveRow } = useControlMotion()
  return (
    <div className="pr-list" data-record-group data-inspect={!!open}>
      <div className="pr-row pr-heading">
        <span>Project</span>
        <span>Lead</span>
        <span>Health</span>
        <span>Target</span>
        <span>Progress</span>
        {change && <span className="pr-status-heading">Status</span>}
      </div>
      {visible.map((row, index) => {
        const p = row.project
        const priority = rowPriority(p, change, saving || editing)
        const events = editing ? {} : rowProps(p)
        const state = 'aria-description' in events ? events['aria-description'] : undefined
        const blockers = row.links.filter((l) => l.direction === 'upstream').map((l) => l.record.title)
        const lead = row.owner?.title || 'Unassigned'
        return (
          <div key={p.id} className="pr-entry">
            {priority.icon}
            <MotionButton
              className="pr-row"
              {...events}
              aria-description={[state, priority.description].filter(Boolean).join(', ')}
              aria-current={p.id === selected || undefined}
              disabled={editing}
              {...interactiveRow}
              layout={reduced ? false : 'position'}
              initial={reduced ? false : { opacity: 0, y: 5 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{
                ...transition,
                opacity: { ...transition, delay: reduced ? 0 : Math.min(index, 4) * 0.025 },
              }}
              onClick={(e) => {
                if (open) return open(p)
                review(p.id, e.currentTarget)
              }}
            >
              {p.id === selected && (
                <motion.span
                  aria-hidden
                  className="pr-selected"
                  layoutId={reduced ? undefined : group + '-row'}
                  transition={transition}
                />
              )}
              <span className="pr-name">
                <ProjectHoverCard
                  title={p.title}
                  color={active(p) ? colors[row.health] : colors.Completed}
                  health={active(p) ? row.health : p.status}
                  lead={lead}
                  date={p.target}
                  total={row.total}
                  complete={row.complete}
                >
                  <span className="clip" style={{ display: 'block' }}>
                    {(p.projectColor || p.projectIcon) && <ProjectIcon item={p} />}
                    {p.pinned && <Pin />}
                    {p.title}
                  </span>
                </ProjectHoverCard>
                {row.objective && (
                  <small className="clip" title={row.objective.title}>
                    {row.objective.title}
                  </small>
                )}
              </span>
              <span className="pr-lead" title={lead}>
                {row.owner ? <Initials name={lead} /> : <small aria-hidden>—</small>}
                <span className="clip">{lead}</span>
              </span>
              <span className="pr-health">
                {change && !active(p) ? <small>—</small> : <ReviewHealth row={row} />}
                {row.blocked && <small title={'Blocked by ' + blockers.join(', ')}>Blocked</small>}
              </span>
              <span className="pr-target" title={p.target || 'No target'}>
                {shortDate(p.target, today) || '—'}
              </span>
              <Progress row={row} />
            </MotionButton>
            {change && <Status item={p} change={change} busy={saving || editing} />}
            {open && (
              <Tooltip
                {...interactive}
                variant="quiet"
                className="pr-inspect"
                disabled={editing}
                aria-expanded={p.id === selected}
                aria-label={'Review ' + p.title}
                hint="Review project"
                onClick={(e) => {
                  review(p.id, e.currentTarget)
                }}
              >
                <PanelRight />
              </Tooltip>
            )}
          </div>
        )
      })}
    </div>
  )
}
