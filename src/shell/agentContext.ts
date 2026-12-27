import { insightView } from '../domains/insights/view.ts'
import { review } from '../domains/insights/review.ts'
import { collectionRows, hasWorkflow } from '../collections/filters.ts'
import { memberPath, memberTab } from '../domains/people/memberRoutes.ts'
import { entryTab } from '../domains/people/growth/queries.ts'
import { isOneOnOne } from '../domains/people/domain.ts'
import { attention, related } from '../domains/workspace/domain.ts'
import { identifier } from '../editor/identifier.ts'
import { names, type RecordItem } from '../workspace.ts'
import { pagePath, routeFor, type Page } from './navigation.ts'

export type AgentSource = {
  page: Page
  id?: string
  item?: RecordItem
  items: RecordItem[]
  today: string
}

export function agentContext({ page, id, item }: AgentSource) {
  if (!id) {
    return {
      id: page.group,
      title: page.label,
      icon: page.icon,
      href: '#/' + pagePath(page) + (page.insightQuery ? '?' + page.insightQuery : ''),
      mention: page.label,
    }
  }
  if (item?.id !== id) return
  const member = item.kind === 'person' || item.kind === 'stakeholder'
  const tab = member ? memberTab(page.memberTab) : 'Overview'
  const path = member ? memberPath(id, tab, item.kind === 'stakeholder') : routeFor(item, page)
  const title = item.title || 'Untitled ' + names[item.kind]
  return {
    id: identifier(item),
    title: tab === 'Overview' ? title : title + ' · ' + tab,
    href: '#/' + path,
  }
}

export function scopedRows({ page, item, items, today }: AgentSource) {
  if (!item) {
    if (page.key === 'strategy')
      return items.filter((r) => ['objective', 'strategy', 'budget'].includes(r.kind))
    if (page.key === 'insights') {
      const { days, to } = insightView(page.key, page.insightQuery, today)
      const { projects, attention, metrics } = review(items, today, days, to)
      return [...new Set([...attention, ...metrics.slice(0, 3), ...projects.map((p) => p.row)])]
    }
    if (page.key === 'health') {
      const { from, to } = insightView(page.key, page.insightQuery, today)
      const rows = collectionRows(page.key, page.kind, items)
      return rows.filter((r) => r.start >= from && r.start <= to)
    }
    if (page.key === 'home') return attention(items, today).map(({ r }) => r)
    return collectionRows(page.key, page.kind, items)
  }
  const tab = memberTab(page.memberTab)
  if (tab === 'Overview') return items.filter((r) => related(item, r))
  const rows = items.filter((r) => r.people?.length === 1 && r.people[0] === item.id)
  if (tab === '1:1s') return rows.filter(isOneOnOne)
  return rows.filter((r) => r.kind === 'growth' && entryTab(r) === (tab === 'Growth' ? 'Overview' : tab))
}

export function localReply(source: AgentSource, prompt: string) {
  const context = agentContext(source)
  if (!context) return
  const { item, page } = source
  if (prompt === 'Summary') {
    if (item && memberTab(page.memberTab) === 'Overview') {
      return [
        context.title,
        hasWorkflow(item.kind) && item.status,
        item.role,
        item.health,
        item.priority,
        item.target && 'Due ' + item.target,
        item.start && [item.start, item.time].filter(Boolean).join(' '),
      ]
        .filter(Boolean)
        .join(' · ')
    }
    const rows = scopedRows(source)
    const label = page.key === 'home' ? 'Needs attention' : context.title
    return [
      label + ' · ' + rows.length + (rows.length === 1 ? ' item' : ' items'),
      ...rows.slice(0, 3).map((row) => row.title),
    ].join('\n')
  }
  if (prompt !== (item ? 'Related items' : 'Recent items')) return
  const rows = scopedRows(source).sort((a, b) => b.updated - a.updated)
  return (
    rows
      .slice(0, 5)
      .map((row) => identifier(row) + ' · ' + row.title)
      .join('\n') || 'No items found.'
  )
}
