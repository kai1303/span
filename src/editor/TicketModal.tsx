import { Maximize2, PanelRightOpen, Pencil } from 'lucide-react'
import { Modal, Button, Tooltip } from '../design-system/primitives'
import { InlineText } from '../design-system/detail'
import { TaskProperties } from '../design-system/TaskProperties'
import { TaskAttachments } from '../design-system/TaskAttachments'
import type { RecordItem } from '../workspace'
import type { Draft } from './drafts'
import { useDraftHeader } from './useDraftHeader'
import { identifier } from './identifier'
import { Workflow } from './Timing'
import { DetailMeta } from './DetailMeta'
import { Notes, supportsWriting } from './Notes'
import { Activity } from './Activity'
import './ticket-modal.css'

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
  const { item, update, commit, error } = draft
  const { status } = useDraftHeader(draft)
  const issue = item.kind === 'issue'
  const context = [item.projectId, item.owner, ...(item.people ?? [])]
    .map((id) => items.find((row) => row.id === id)?.title)
    .filter(Boolean)
  const body = {
    label: item.kind === 'link' ? 'URL' : 'Description',
    onChange: (body: string) => update({ body }),
    onCommit: draft.finish,
  }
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
      <div className="ed-ticket">
        <InlineText
          heading
          label="Title"
          placeholder="Title"
          value={item.title}
          onChange={(title) => update({ title })}
          onCommit={draft.finish}
        />
        {error && (
          <div className="line" role="alert">
            <span>{error}</span>
            <Button variant="pill" onClick={() => void commit()}>
              Retry
            </Button>
            <Button variant="quiet" onClick={draft.discard}>
              Discard
            </Button>
          </div>
        )}
        {issue ? (
          <TaskProperties layout="inline" {...{ item, items, update }} showDate />
        ) : (
          <div className="line ed-ticket-meta">
            <Workflow {...{ item, items, update }} />
            {item.role && <small>{item.role}</small>}
            {!!context.length && <small>{[...new Set(context)].join(' · ')}</small>}
            <DetailMeta item={item} />
          </div>
        )}
        {item.summary && <p>{item.summary}</p>}
        {supportsWriting(item) ? (
          <Notes {...body} {...{ item, items, today }} placeholder="Add description…" />
        ) : (
          <InlineText
            {...body}
            singleLine={item.kind === 'link'}
            value={item.body}
            placeholder={item.kind === 'link' ? 'https://' : 'Add description…'}
          />
        )}
        {item.kind === 'decision' && (
          <InlineText
            label="Decision rationale"
            placeholder="Add rationale…"
            value={item.rationale ?? ''}
            onChange={(rationale) => update({ rationale })}
            onCommit={draft.finish}
          />
        )}
        <TaskAttachments files={item.attachments} />
        <Activity {...draft} issue={issue} />
      </div>
    </Modal>
  )
}
