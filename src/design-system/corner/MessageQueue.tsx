import { Check, ListOrdered, Pencil, Play, X } from 'lucide-react'
import { motion } from 'motion/react'
import { useControlMotion } from '../motion'
import { TextArea, Tooltip } from '../primitives'
import { promptLimit, messageTitle } from './agent'
import type { useTurnQueue } from './useTurnQueue'

export function MessageQueue({ queue }: { queue: ReturnType<typeof useTurnQueue> }) {
  const { reveal } = useControlMotion()
  const { items, edit, cancel } = queue
  if (!items.length) return null
  const paused = items[0].paused
  return (
    <div className="cp-queue" role="region" aria-label="Message queue">
      <div className="line cp-queue-head">
        <ListOrdered />
        <span role="status">
          {items.length} queued{paused ? ' · Paused' : ''}
        </span>
        {paused && (
          <Tooltip
            variant="quiet"
            className="end"
            hint="Resume queue"
            aria-label="Resume queue"
            onClick={() => queue.pause(items[0].id, false)}
          >
            <Play />
          </Tooltip>
        )}
      </div>
      {items.map((item) => (
        <motion.div {...reveal} className="line cp-queue-item" key={item.key}>
          {item.edit !== undefined ? (
            <>
              <TextArea
                aria-label="Queued message"
                autoFocus
                rows={2}
                maxLength={promptLimit}
                value={item.edit}
                onChange={(e) => edit(item.key, e.target.value)}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing) return
                  if (e.key === 'Escape') {
                    e.stopPropagation()
                    edit(item.key)
                  } else if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault()
                    if (item.edit?.trim()) edit(item.key, undefined, true)
                  }
                }}
              />
              <Tooltip
                variant="quiet"
                aria-label="Save queued message"
                hint="Save queued message"
                disabled={!item.edit.trim()}
                onClick={() => edit(item.key, undefined, true)}
              >
                <Check />
              </Tooltip>
              <Tooltip
                variant="quiet"
                aria-label="Discard edits"
                hint="Discard edits"
                onClick={() => edit(item.key)}
              >
                <X />
              </Tooltip>
            </>
          ) : (
            <>
              <span className="clip" title={messageTitle(item.message)}>
                {messageTitle(item.message)}
              </span>
              <Tooltip
                variant="quiet"
                aria-label="Edit queued message"
                hint="Edit queued message"
                onClick={() => edit(item.key, item.message.text)}
              >
                <Pencil />
              </Tooltip>
              <Tooltip
                variant="quiet"
                aria-label="Cancel queued message"
                hint="Cancel queued message"
                onClick={() => cancel(item.key)}
              >
                <X />
              </Tooltip>
            </>
          )}
        </motion.div>
      ))}
    </div>
  )
}
