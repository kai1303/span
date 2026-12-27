import { finishesEdit } from '../primitives/inlineEdit'
import { useState } from 'react'
import { motion } from 'motion/react'
import { Button, Dropdown, Panel, Popover, TextArea, Tooltip } from '../primitives'
import { useControlMotion } from '../motion'
import { TaskAttachments } from '../TaskAttachments'
import { TaskIcon } from '../TaskIcon'
import type { RecordItem } from '../../workspace'
import { type ActivityEvent, When } from './ActivityFeed'
import { AttachButton, ReactButton, type Discussion } from './IssueTools'
import { IssueIcon } from './IssueIcon'
import './issue-activity.css'

type Comment = NonNullable<RecordItem['comments']>[number]
type Props = Discussion & { changes: ActivityEvent[]; error?: string }
function Avatar() {
  return (
    <span className="it-avatar" aria-hidden>
      Y
    </span>
  )
}
function Compose({ replyTo, send }: { replyTo?: string; send: (comment: Comment) => void }) {
  const [body, type] = useState('')
  const [files, attach] = useState<Comment['attachments']>([])
  const [busy, wait] = useState(false)
  const ready = !!body.trim() && !busy
  function submit() {
    if (!ready) return
    send({
      id: crypto.randomUUID(),
      body: body.trim(),
      at: Date.now(),
      ...(replyTo ? { replyTo } : {}),
      ...(files?.length ? { attachments: files } : {}),
    })
    type('')
    attach([])
  }
  return (
    <div className="it-compose" data-reply={replyTo ? true : undefined}>
      <Avatar />
      <div className="it-content">
        <TextArea
          aria-label={replyTo ? 'Reply' : 'Comment'}
          rows={1}
          placeholder={replyTo ? 'Leave a reply…' : 'Leave a comment…'}
          value={body}
          maxLength={10000}
          onChange={(e) => type(e.target.value)}
          onKeyDown={(event) => {
            if (!finishesEdit(event.nativeEvent)) return
            event.preventDefault()
            event.stopPropagation()
            if (event.key === 'Escape') event.currentTarget.blur()
            else if (!event.repeat) submit()
          }}
        />
        <TaskAttachments files={files} remove={(i) => attach(files?.filter((_, j) => i !== j))} />
      </div>
      <AttachButton files={files} change={attach} reading={wait} />
      <Tooltip
        className="it-icon it-send"
        aria-label={replyTo ? 'Submit reply' : 'Submit comment'}
        hint="Submit (⌘ Enter)"
        disabled={!ready}
        onClick={submit}
      >
        <IssueIcon name="send" />
      </Tooltip>
    </div>
  )
}
function Entry({ comment, edit }: { comment: Comment; edit: (comment: Comment) => void }) {
  const [draft, set] = useState<string>()
  const [message, notify] = useState('')
  return (
    <div className="it-entry">
      <div className="it-by">
        <Avatar />
        You <When at={comment.at} />
        <div className="it-actions">
          <ReactButton values={comment.reactions} change={(reactions) => edit({ ...comment, reactions })} />
          <Dropdown
            className="it-icon"
            label="Comment options"
            trigger={<TaskIcon name="more" />}
            options={[
              { value: 'edit', label: 'Edit comment' },
              { value: 'copy', label: 'Copy text' },
            ]}
            onSelect={(key) => {
              if (key === 'edit') set(comment.body)
              else
                void navigator.clipboard.writeText(comment.body).then(
                  () => notify('Copied'),
                  () => notify('Clipboard unavailable'),
                )
            }}
          />
        </div>
      </div>
      {message && <small role="status">{message}</small>}
      {draft !== undefined ? (
        <>
          <TextArea
            aria-label="Edit comment"
            autoFocus
            maxLength={10000}
            value={draft}
            onChange={(e) => set(e.target.value)}
          />
          <Button variant="quiet" onClick={() => set(undefined)}>
            Cancel
          </Button>
          <Button
            variant="primary"
            disabled={!draft.trim()}
            onClick={() => {
              edit({ ...comment, body: draft.trim() })
              set(undefined)
            }}
          >
            Save
          </Button>
        </>
      ) : (
        <p>{comment.body}</p>
      )}
      <TaskAttachments files={comment.attachments} />
    </div>
  )
}
export function IssueActivity({ changes, error, data, update }: Props) {
  const [expanded, show] = useState(false)
  const { reveal } = useControlMotion()
  const comments = data.comments ?? []
  const watched = data.watching !== false
  const events = [
    ...changes,
    ...comments.filter((c) => !c.replyTo).map((c) => ({ ...c, author: 'You' })),
  ].sort((a, b) => a.at - b.at)
  const send = (comment: Comment) => update({ comments: [...comments, comment] })
  const edit = (comment: Comment) =>
    update({ comments: comments.map((c) => (c.id === comment.id ? comment : c)) })
  const subscribe = (
    <Tooltip
      variant="quiet"
      hint="Updates in other open Span tabs"
      aria-label={watched ? 'Unsubscribe from issue' : 'Subscribe to issue'}
      onClick={() => update({ watching: !watched })}
    >
      {watched ? 'Unsubscribe' : 'Subscribe'}
    </Tooltip>
  )
  return (
    <Panel className="it-activity" aria-label="Activity">
      <div className="it-top">
        <h3>Activity</h3>
        {subscribe}
        <Popover
          label="Change subscribers"
          className="it-icon"
          surface="it-watch"
          trigger={watched ? <Avatar /> : <IssueIcon name="plus" />}
        >
          {() => (
            <>
              <b>Subscribers</b>
              <div className="line">
                <Avatar /> You {subscribe}
              </div>
              <small>Get activity notices in other open Span tabs.</small>
            </>
          )}
        </Popover>
      </div>
      {error && <small role="alert">{error}</small>}
      {events.length > 8 && !expanded && (
        <Button variant="quiet" onClick={() => show(true)}>
          Show {events.length - 8} earlier updates
        </Button>
      )}
      {events.slice(expanded ? 0 : -8).map((e) =>
        !e.author ? (
          <div key={e.id} className="it-event">
            <Avatar />
            <span>
              {e.body} · <When at={e.at} />
            </span>
          </div>
        ) : (
          <motion.div key={e.id} {...reveal} className="it-thread">
            <Entry comment={e} edit={edit} />
            {comments
              .filter((c) => c.replyTo === e.id)
              .map((c) => (
                <Entry key={c.id} comment={c} edit={edit} />
              ))}
            <Compose replyTo={e.id} send={send} />
          </motion.div>
        ),
      )}
      <Compose send={send} />
    </Panel>
  )
}
