import type { NotificationReads, NotificationState, RecordItem } from '../../workspace.ts'
import type { dailyBriefing } from './home/briefingSignals.ts'
import { attention } from './domain.ts'

export const briefingId = '@briefing'
type Notice =
  | ReturnType<typeof attention>[number]
  | {
      reason: 'briefing'
      r: { id: string; title: string; updated: number }
      label: string
    }
export type NotificationRow = Notice & { unread: boolean; snoozedUntil: number }

const labels = {
  Risk: 'risk',
  Ownership: 'ownership change',
  Decision: 'decision conflict',
  Commitment: 'commitment',
}
export function notifications(
  items: RecordItem[],
  today: string,
  reads: NotificationReads = {},
  now = 0,
  groups?: ReturnType<typeof dailyBriefing>,
  followups = 0,
): NotificationRow[] {
  const notices: Notice[] = attention(items, today).filter(
    ({ r }) => r.kind !== 'issue' || r.watching !== false,
  )
  const summary = groups
    ?.filter((g) => g.items.length)
    .map((g) => g.items.length + ' ' + labels[g.category] + (g.items.length === 1 ? '' : 's'))
    .join(' · ')
  const label = [followups ? followups + ' follow-up' + (followups === 1 ? '' : 's') : '', summary]
    .filter(Boolean)
    .join(' · ')
  if (label)
    notices.unshift({
      reason: 'briefing',
      label,
      r: { id: briefingId, title: 'Daily briefing', updated: Date.parse(today) },
    })
  return notices.flatMap((row) => {
    const saved = reads[row.r.id]
    const current = saved?.updated === row.r.updated
    const matches = current && saved.reason === row.reason
    if (matches && saved.state === 'dismissed') return []
    // An explicit snooze can span midnight, even as a deadline changes stage.
    const until =
      (current || row.reason === 'briefing') && typeof saved?.state === 'object'
        ? saved.state.snoozedUntil
        : 0
    const snoozedUntil = until > now ? until : 0
    const unread = !snoozedUntil && (!matches || saved.state !== undefined)
    return [{ ...row, unread, snoozedUntil }]
  })
}

export function receipts(rows: NotificationRow[], state?: NotificationState): NotificationReads {
  return Object.fromEntries(
    rows.map(({ r, reason }) => [r.id, { updated: r.updated, reason, ...(state && { state }) }]),
  )
}

export function unreadReceipts(rows: NotificationRow[]): NotificationReads {
  return receipts(rows.filter((row) => row.unread))
}

// Compare the whole inbox, independent of search, filters and the selected page.
export function hasNewNotification(
  previous: NotificationRow[] | undefined,
  rows: NotificationRow[],
  reads: NotificationReads = {},
) {
  if (!previous) return false
  const before = new Map(previous.map((row) => [row.r.id, row]))
  return rows.some(({ r, reason, unread }) => {
    // Background evidence refreshes and day rollover should never play a chime.
    if (!unread || reason === 'briefing') return false
    const saved = reads[r.id]
    // Mark unread, manual unsnooze and undo all restore an existing alert.
    if (saved?.updated === r.updated && saved.reason === reason && saved.state === 'unread') return false
    const old = before.get(r.id)
    // Editing an already-unread task can change its version on every autosave.
    return !old || !old.unread || old.reason !== reason
  })
}
