import { dateKey, moveDay, parseDay } from '../../../design-system/dates.ts'
import type { Post, times } from './model.ts'

export const layouts = ['Feed', 'Grid', 'Compact'] as const
export type Layout = (typeof layouts)[number]
export type FeedPosition = {
  source: string
  time: (typeof times)[number]
  query: string
  layout: Layout
  scroll: number
  origin: string
  order: string[]
}
export function storedLayout(): Layout {
  try {
    const value = localStorage.getItem('span.ic.blogs.layout')
    return layouts.find((l) => l === value) ?? 'Feed'
  } catch {
    return 'Feed'
  }
}
export function groupArticles(rows: [string, Post][], today: string) {
  const yesterday = moveDay(today, -1)
  const groups = new Map<string, typeof rows>()
  for (const row of rows) {
    const date = dateKey(new Date(row[1].published))
    const label =
      date === today
        ? 'Today'
        : date === yesterday
          ? 'Yesterday'
          : parseDay(date).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })
    if (!groups.has(label)) groups.set(label, [])
    groups.get(label)!.push(row)
  }
  return Array.from(groups)
}

export function neighbors(order: string[], id: string) {
  const i = order.indexOf(id)
  return { previous: i > 0 ? order[i - 1] : undefined, next: i >= 0 ? order[i + 1] : undefined }
}
