import { useMemo, useState } from 'react'
import { toast } from '../../../design-system/primitives'
import type { NotificationReads, NotificationState, Workspace } from '../../../workspace'
import { notifications, receipts, type NotificationRow } from '../notifications'
import { useBriefing } from '../home/useBriefing'
import { useNotificationSound } from './useNotificationSound'

export function useInbox(
  workspace: Workspace | undefined,
  today: string,
  now: number,
  save: (changes: NotificationReads) => Promise<void>,
  readingBriefing: 'home' | 'inbox' | undefined,
  outcomeTime = now,
) {
  const briefing = useBriefing(workspace, today, readingBriefing, outcomeTime)
  const rows = useMemo(
    () =>
      workspace
        ? notifications(
            workspace.items,
            today,
            workspace.notificationReads,
            now,
            briefing.groups,
            briefing.followups,
          )
        : [],
    [workspace, today, now, briefing.groups, briefing.followups],
  )
  const sound = useNotificationSound(workspace, rows)
  const active = rows.filter((row) => !row.snoozedUntil)
  const unread = active.filter((row) => row.unread)
  const [pending, setPending] = useState(0)

  async function persist(changes: NotificationReads) {
    setPending((n) => n + 1)
    try {
      await save(changes)
      return true
    } catch {
      toast.error('Could not update notifications. Please try again.')
      return false
    } finally {
      setPending((n) => n - 1)
    }
  }
  async function update(selected: NotificationRow[], state?: NotificationState) {
    if (!selected.length) return
    if (!(await persist(receipts(selected, state))) || state !== 'dismissed') return
    const previous = Object.fromEntries(
      selected.map(({ r, reason, unread, snoozedUntil }) => [
        r.id,
        {
          updated: r.updated,
          reason,
          state: snoozedUntil ? { snoozedUntil } : unread ? ('unread' as const) : undefined,
        },
      ]),
    )
    toast.info(selected.length === 1 ? 'Notification dismissed' : 'Notifications dismissed', {
      action: {
        label: 'Undo',
        onClick: () => {
          void persist(previous)
        },
      },
    })
  }
  return { briefing, rows, active, unread, saving: pending > 0, update, sound }
}
export type InboxModel = ReturnType<typeof useInbox>
