import { identifier } from '../../../editor/identifier.ts'
import { names, type RecordItem } from '../../../workspace.ts'
import type { NotificationRow } from '../notifications.ts'

export const defaults = {
  query: '',
  reason: '',
  project: '',
  owner: '',
  status: '',
  priority: '',
  unreadOnly: false,
  unreadFirst: false,
  showSnoozed: false,
  priorityInbox: false,
  oldest: false,
  other: false,
}
export type Filters = typeof defaults

export function isPriority({ r, reason }: NotificationRow) {
  return (
    reason === 'briefing' ||
    ['overdue', 'today', 'risk', 'prep'].includes(reason) ||
    r.priority === 'Urgent' ||
    r.priority === 'High'
  )
}

export function inboxRows(
  rows: NotificationRow[],
  items: RecordItem[],
  filters: Filters,
  selected?: string,
  openedUnread = false,
) {
  const titles = new Map(items.map((r) => [r.id, r.title]))
  const words = filters.query.toLowerCase().split(/\s+/).filter(Boolean)
  const matches = rows.filter(({ r, reason, label, snoozedUntil, unread }) => {
    if (snoozedUntil && !filters.showSnoozed) return false
    if (filters.unreadOnly && !unread && r.id !== selected) return false
    if (filters.reason && filters.reason !== reason) return false
    if (reason === 'briefing') {
      if (filters.owner || filters.project || filters.status || filters.priority) return false
      const text = (r.title + ' ' + label).toLowerCase()
      return words.every((word) => text.includes(word))
    }
    if (filters.owner && filters.owner !== r.owner) return false
    if (filters.project && filters.project !== r.projectId) return false
    if (filters.status && filters.status !== r.status) return false
    if (filters.priority && filters.priority !== r.priority) return false
    if (!words.length) return true
    const text = [
      r.title,
      r.id,
      identifier(r),
      names[r.kind],
      label,
      r.priority,
      r.status,
      titles.get(r.projectId),
      titles.get(r.owner ?? ''),
    ]
      .join(' ')
      .toLowerCase()
    return words.every((word) => text.includes(word))
  })
  const priority = matches.filter(isPriority).length
  const visible = filters.priorityInbox ? matches.filter((row) => isPriority(row) !== filters.other) : matches
  // Opening an unread row should not move it under the keyboard cursor.
  const unreadGroup = (row: NotificationRow) => Number(row.unread || (openedUnread && row.r.id === selected))
  visible.sort((a, b) => {
    if (filters.unreadFirst) {
      const group = unreadGroup(b) - unreadGroup(a)
      if (group) return group
    }
    return (filters.oldest ? 1 : -1) * (a.r.updated - b.r.updated)
  })
  return { visible, priority, other: matches.length - priority }
}

export function snoozeTime(now: Date, interval: string) {
  if (interval === 'hour') return now.getTime() + 3600000
  const wake = new Date(now)
  wake.setDate(wake.getDate() + (interval === 'week' ? 7 : 1))
  wake.setHours(9, 0, 0, 0)
  return wake.getTime()
}
