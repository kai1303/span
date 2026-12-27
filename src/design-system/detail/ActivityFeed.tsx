import { finishesEdit } from '../primitives/inlineEdit'
import { useState } from 'react'
import { motion } from 'motion/react'
import { ArrowUp } from 'lucide-react'
import { Button, Initials, Panel, TextArea, Tooltip } from '../primitives'
import { useControlMotion } from '../motion'
import './activity.css'

export type ActivityEvent = { id: string; at: number; body: string; author?: string }
type Props = { events: ActivityEvent[]; error?: string; onComment: (body: string) => void }
export function When({ at }: { at: number }) {
  const elapsed = Math.max(0, Math.floor((Date.now() - at) / 60000))
  const relative =
    elapsed < 1
      ? 'just now'
      : elapsed < 60
        ? elapsed + 'm ago'
        : elapsed < 1440
          ? Math.floor(elapsed / 60) + 'h ago'
          : Math.floor(elapsed / 1440) + 'd ago'
  return <time title={new Date(at).toLocaleString()}>{relative}</time>
}

export function ActivityFeed({ events, error, onComment }: Props) {
  const [text, type] = useState('')
  const [expanded, expand] = useState(false)
  const { reveal } = useControlMotion()
  function submit() {
    if (!text.trim()) return
    onComment(text.trim())
    type('')
  }
  return (
    <Panel className="ds-activity" aria-label="Activity">
      <h2>Activity</h2>
      {error && <small role="alert">{error}</small>}
      {events.length > 8 && !expanded && (
        <Button variant="quiet" onClick={() => expand(true)}>
          Show {events.length - 8} earlier updates
        </Button>
      )}
      {events.slice(expanded ? 0 : -8).map((event) =>
        !event.author ? (
          <div className="ds-activity-event" key={event.id}>
            {event.body} · <When at={event.at} />
          </div>
        ) : (
          <motion.div {...reveal} key={event.id} className="ds-activity-comment">
            <div className="line">
              <Initials name={event.author} /> {event.author} <When at={event.at} />
            </div>
            <p>{event.body}</p>
          </motion.div>
        ),
      )}
      <div className="line ds-activity-compose">
        <TextArea
          rows={1}
          maxLength={10000}
          aria-label="Comment"
          placeholder="Leave a comment…"
          value={text}
          onChange={(e) => type(e.target.value)}
          onKeyDown={(event) => {
            if (!finishesEdit(event.nativeEvent)) return
            event.preventDefault()
            event.stopPropagation()
            if (event.key === 'Escape') event.currentTarget.blur()
            else if (!event.repeat) submit()
          }}
        />
        <Tooltip
          variant="icon"
          aria-label="Send comment"
          hint="Send comment (⌘ Enter)"
          disabled={!text.trim()}
          onClick={submit}
        >
          <ArrowUp />
        </Tooltip>
      </div>
    </Panel>
  )
}
