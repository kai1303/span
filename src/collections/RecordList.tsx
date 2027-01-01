import { Glyph } from '../controls/Status'
import { motion } from 'motion/react'
import { useControlMotion } from '../design-system/motion'
import { useRecordRows } from './useRecordRows'
import { useRecordChange } from './useRecordChange'
import { ArrowUpRight, Pin } from 'lucide-react'
import { TooltipLink, Button, Checkbox, Field, Tooltip } from '../design-system/primitives'
import { Status } from '../design-system/WorkflowStatus'
import { rowPriority } from '../design-system/priorityOptions'
import { active } from '../domains/workspace/domain'
import { detail, shortDate } from './labels'
import { names, type RecordItem } from '../workspace'
import { hasWorkflow } from './filters'
import './records.css'

type Props = {
  rows: RecordItem[]
  items: RecordItem[]
  open: (item: RecordItem) => void
  today: string
  change?: (item: RecordItem) => void
  saving?: boolean
  describe?: (item: RecordItem) => string | undefined
}

type EditableProps = Omit<Props, 'change' | 'saving'> & { save: (row: RecordItem) => Promise<void> }

export function EditableRecordList({ save, ...props }: EditableProps) {
  const { change, saving, error } = useRecordChange(save)
  return (
    <>
      {error && <p role="alert">{error}</p>}
      <RecordList {...props} change={change} saving={saving} />
    </>
  )
}

export function RecordList({ rows, items, open, today, change, saving, describe }: Props) {
  const { transition, reduced } = useControlMotion()
  const rowProps = useRecordRows()
  const index = new Map(items.map((r) => [r.id, r]))
  const mixed = rows.some((r) => r.kind !== rows[0].kind)
  return (
    <div className="cr-list">
      {rows.map((r) => {
        const done = r.status === 'Completed'
        const owner = index.get(r.owner || r.people?.[0] || '')
        const project = index.get(r.projectId)
        const date = r.kind === 'meeting' ? r.start : r.target || r.start
        const meta = describe?.(r) ?? detail(r, items, today)
        const work = r.kind === 'issue' || r.kind === 'project'
        const toggle = r.kind === 'issue' && change
        const priority = work ? rowPriority(r, change, saving) : undefined
        return (
          <motion.div
            layout={reduced ? false : 'position'}
            transition={transition}
            key={r.id}
            className="line cr-row"
            {...rowProps(r)}
          >
            {toggle && r.status === 'Canceled' && <span className="cr-toggle" aria-hidden />}
            {toggle && r.status !== 'Canceled' && (
              <Field className="cr-toggle">
                <Checkbox
                  checked={done}
                  disabled={saving}
                  aria-label={(done ? 'Reopen ' : 'Complete ') + r.title}
                  onChange={() => change({ ...r, status: done ? 'In Progress' : 'Completed' })}
                />
              </Field>
            )}
            {priority?.icon}
            <Button
              data-row-title
              className="cr-name"
              aria-description={priority?.description}
              onClick={() => open(r)}
            >
              <span className="line">
                {(r.kind === 'document' || r.kind === 'link') && <Glyph item={r} />}
                {r.pinned && <Pin />}
                <span className="clip">{r.title}</span>
              </span>
              {(mixed || meta) && (
                <small className="clip" data-health={meta}>
                  {[mixed && names[r.kind], meta].filter(Boolean).join(' · ')}
                </small>
              )}
            </Button>
            {project && (
              <Tooltip
                data-record-link={project.id}
                hint={project.title}
                className="clip cr-ref"
                onClick={() => open(project)}
              >
                {project.title}
              </Tooltip>
            )}
            {owner && (
              <Tooltip
                data-record-link={owner.id}
                hint={owner.title}
                className="clip cr-ref"
                onClick={() => open(owner)}
              >
                {owner.title}
              </Tooltip>
            )}
            {work && change ? (
              <Status item={r} change={change} busy={saving} />
            ) : (
              hasWorkflow(r.kind) && <Status stage={r.status} />
            )}
            {(date || toggle) && (
              <small className="cr-date" data-late={!!r.target && r.target < today && active(r)}>
                {shortDate(date, today)}
              </small>
            )}
            {r.kind === 'link' && (
              <TooltipLink
                href={r.body}
                hint={r.body}
                aria-label={'Open link ' + r.title}
                target="_blank"
                rel="noreferrer"
              >
                <ArrowUpRight />
              </TooltipLink>
            )}
          </motion.div>
        )
      })}
    </div>
  )
}
