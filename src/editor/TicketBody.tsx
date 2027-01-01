import { isContributor } from '../domains/workspace/identity'
import { TaskContext } from '../domains/workspace/TaskContext'
import type { ReactNode } from 'react'
import { Button } from '../design-system/primitives'
import { InlineText } from '../design-system/detail'
import { TaskProperties } from '../design-system/TaskProperties'
import { TaskAttachments } from '../design-system/TaskAttachments'
import type { RecordItem } from '../workspace'
import type { Draft } from './drafts'
import { Workflow } from './Timing'
import { DetailMeta } from './DetailMeta'
import { Notes, supportsWriting } from './Notes'
import { Activity } from './Activity'
import './ticket-modal.css'

type Props = { draft: Draft; items: RecordItem[]; today: string; children?: ReactNode }

export function TicketBody({ draft, items, today, children }: Props) {
  const { item, update, commit, error } = draft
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
      {children}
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
      {isContributor && issue && <TaskContext draft={draft} items={items} />}
      <Activity {...draft} issue={issue} />
    </div>
  )
}
