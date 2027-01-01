import { ArrowLeft, Maximize2, PanelRightOpen, Pencil, ScanSearch } from 'lucide-react'
import { Modal, Tooltip } from '../design-system/primitives'
import { ProjectPreview } from '../domains/delivery/ProjectPreview'
import { MemberPreview } from '../domains/people/MemberPreview'
import type { RecordItem } from '../workspace'
import type { Draft } from './drafts'
import { useDraftHeader } from './useDraftHeader'
import { identifier } from './identifier'
import { TicketBody } from './TicketBody'

type Props = {
  draft: Draft
  investigateIssue?: () => void
  items: RecordItem[]
  today: string
  now: Date
  previewRelated: (item: RecordItem) => void
  parentId?: string
  backToPreview?: () => void
  close: () => void
  review?: () => void
  openFullPage: (item: RecordItem) => void
  edit: (item: RecordItem) => void
}

export function TicketModal({
  draft,
  investigateIssue,
  items,
  today,
  now,
  close,
  openFullPage,
  edit,
  review,
  previewRelated,
  parentId,
  backToPreview,
}: Props) {
  const { item, commit } = draft
  const { status } = useDraftHeader(draft)
  const parent = parentId && items.find((row) => row.id === parentId)
  const backLabel = parent && parent.kind === 'project' ? 'Back to project' : 'Back to team member'
  return (
    <Modal
      size="corner"
      contentKey={item.id}
      title={
        item.kind === 'project' ? 'Project health' : item.kind === 'person' ? 'Team member' : identifier(item)
      }
      onClose={close}
      headerAction={
        <>
          <small role="status">{status}</small>
          {parent && backToPreview && (
            <Tooltip variant="quiet" aria-label={backLabel} hint={backLabel} onClick={backToPreview}>
              <ArrowLeft />
            </Tooltip>
          )}
          {investigateIssue && (
            <Tooltip
              variant="quiet"
              aria-label="Investigate with AI"
              hint="Investigate with AI"
              onClick={investigateIssue}
            >
              <ScanSearch />
            </Tooltip>
          )}
          {review && (
            <Tooltip
              variant="quiet"
              aria-label="Review details"
              hint="Review details"
              onClick={async () => {
                if (!(await commit())) return
                close()
                review()
              }}
            >
              <PanelRightOpen />
            </Tooltip>
          )}
          <Tooltip
            variant="quiet"
            aria-label="Edit record"
            hint="Edit"
            onClick={async () => {
              if (await commit()) edit(item)
            }}
          >
            <Pencil />
          </Tooltip>
          <Tooltip
            variant="quiet"
            aria-label="Open full page"
            hint="Open full page"
            onClick={() => openFullPage(item)}
          >
            <Maximize2 />
          </Tooltip>
        </>
      }
    >
      <TicketBody {...{ draft, items, today }}>
        {item.kind === 'project' && (
          <ProjectPreview project={item} {...{ items, today }} open={previewRelated} />
        )}
        {item.kind === 'person' && (
          <MemberPreview personId={item.id} {...{ items, today, now }} open={previewRelated} />
        )}
      </TicketBody>
    </Modal>
  )
}
