import { Maximize2, PanelRightOpen, Pencil } from 'lucide-react'
import { Modal, Tooltip } from '../design-system/primitives'
import type { RecordItem } from '../workspace'
import type { Draft } from './drafts'
import { useDraftHeader } from './useDraftHeader'
import { identifier } from './identifier'
import { TicketBody } from './TicketBody'

type Props = {
  draft: Draft
  items: RecordItem[]
  today: string
  close: () => void
  review?: () => void
  openFullPage: (item: RecordItem) => void
  edit: (item: RecordItem) => void
}

export function TicketModal({ draft, items, today, close, openFullPage, edit, review }: Props) {
  const { item, commit } = draft
  const { status } = useDraftHeader(draft)
  return (
    <Modal
      size="corner"
      contentKey={item.id}
      title={identifier(item)}
      onClose={close}
      headerAction={
        <>
          <small role="status">{status}</small>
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
      <TicketBody {...{ draft, items, today }} />
    </Modal>
  )
}
