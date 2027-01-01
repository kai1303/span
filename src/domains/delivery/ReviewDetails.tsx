import { ArrowUpRight } from 'lucide-react'
import { Status, type StatusEdit } from '../../design-system/WorkflowStatus'
import { MotionButton } from '../../design-system/primitives'
import { DependencyRow, useControlMotion } from '../../design-system'
import { shortDate } from '../../collections/labels'
import type { RecordItem } from '../../workspace'
import { ReviewHealth } from './ProjectRows'
import type { Review } from './review'
import { UpdateComposer } from './UpdateComposer'
import './review-details.css'

type Props = Partial<StatusEdit> & {
  current: Review
  today: string
  editing: boolean
  edit: (value: boolean) => void
  open?: (item: RecordItem) => void
  follow: (item: RecordItem) => void
  save: (item: RecordItem) => Promise<void>
}

export function ReviewDetails({ current, today, editing, edit, open, follow, save, change, busy }: Props) {
  const { interactive } = useControlMotion()
  return (
    <>
      {current.links.map((link) => (
        <DependencyRow
          key={link.id}
          direction={link.direction}
          title={link.record.title}
          disabled={editing}
          onOpen={() => follow(link.record)}
        />
      ))}
      <div className="pr-property">
        <small>Lead</small>
        {current.owner?.title || 'Unassigned'}
      </div>
      <div className="pr-property">
        <small>Target date</small>
        {shortDate(current.project.target, today) || 'No target'}
      </div>
      <div className="pr-property">
        <small>Health</small>
        <ReviewHealth row={current} />
      </div>
      {current.reason && <small className="pr-reason">{current.reason}</small>}
      <div className="pr-property">
        <small>Status</small>
        {change ? (
          <Status item={current.project} change={change} busy={busy || editing} />
        ) : (
          <Status stage={current.project.status} />
        )}
      </div>
      <UpdateComposer review={current} {...{ today, save, editing, edit }} />
      {open && (
        <MotionButton
          variant="quiet"
          className="pr-open"
          {...interactive}
          disabled={editing}
          onClick={() => open(current.project)}
        >
          Open project <ArrowUpRight />
        </MotionButton>
      )}
    </>
  )
}
