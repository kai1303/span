import { useEffect } from 'react'
import { shortcutBlocked } from '../../../shell/shortcuts'
import type { NotificationRow } from '../notifications'
import type { Action } from './InboxList'
import type { InboxModel } from './useInbox'

type Props = {
  enabled: boolean
  visible: NotificationRow[]
  index: number
  inbox: InboxModel
  showSearch: () => void
  choose: (row: NotificationRow) => void
  close: () => void
  act: Action
  snooze: () => void
}

export function useInboxKeys({
  enabled,
  visible,
  index,
  inbox,
  showSearch,
  choose,
  close,
  act,
  snooze,
}: Props) {
  const row = visible[index]
  useEffect(() => {
    if (!enabled) return
    function key(e: KeyboardEvent) {
      if (shortcutBlocked(e) || e.repeat) return
      const k = e.key.toLowerCase()
      if ((e.metaKey || e.ctrlKey) && k === 'f') {
        e.preventDefault()
        showSearch()
        return
      }
      if (e.metaKey || e.ctrlKey) return
      if (e.altKey && (k === 'u' || e.code === 'KeyU')) {
        e.preventDefault()
        if (!inbox.saving) void inbox.update(inbox.unread)
        return
      }
      if (e.altKey) return
      if (e.shiftKey && k === 'backspace') {
        e.preventDefault()
        if (!inbox.saving)
          void inbox.update(
            inbox.active.filter((item) => !item.unread),
            'dismissed',
          )
        return
      }
      if (e.shiftKey) return
      if (['arrowdown', 'arrowup', 'j', 'k'].includes(k)) {
        e.preventDefault()
        const down = k === 'arrowdown' || k === 'j'
        const next = visible[index === -1 ? (down ? 0 : visible.length - 1) : index + (down ? 1 : -1)]
        if (next) choose(next)
      } else if (row && k === 'escape') {
        e.preventDefault()
        close()
      } else if (row && (k === 'u' || k === 'h' || k === 'backspace')) {
        e.preventDefault()
        if (inbox.saving) return
        if (k === 'h' && !row.snoozedUntil) snooze()
        else if (k === 'backspace') act(row, 'dismiss')
        else if (k === 'u' && !row.snoozedUntil) act(row, 'toggle')
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
}
