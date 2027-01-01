import type { ReadingView } from '../readingView'
import { recordGlyphs, workspaceGlyphs } from '../design-system/workspaceGlyphs.ts'
import { navigationGlyphs } from './navigationGlyphs.ts'
import { visibleKnowledge } from '../domains/workspace/knowledgeMap.ts'
import { reportable } from '../domains/insights/privacy.ts'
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
  projectKnowledge?: ReturnType<typeof import('../domains/workspace/knowledgeIndex').knowledgeIndex>
  repositories?: import('../domains/workspace/knowledgeMap').RepositoryNode[]
  development?: import('../domains/workspace/developmentGraph').Development
  observationTime?: number
  example?: boolean
  monitoring?: import('../domains/operations/infrastructure').Topology
  graphNode?: import('../domains/workspace/graphQuestion').QuestionNode & {
    page: Page
    monitoring: import('../domains/operations/infrastructure').Topology
    now: number
    example: boolean
  }
  preferences?: import('../domains/workspace/learning.ts').Preferences
  briefing?: Pick<
    import('../domains/workspace/home/briefingInputs.ts').BriefingInputs,
    'changes' | 'missing' | 'calibration'
  >
  claims?: import('../domains/workspace/knowledge.ts').Claim[]
  role?: import('./entry.ts').WorkspaceRole
  visible?: Set<string>
  picked?: Set<string>
  readingOffset?: number
  view?: ReadingView
  surface?: 'preview' | 'inbox' | 'details'
  page: Page
  id?: string
  item?: RecordItem
  items: RecordItem[]
  today: string
}

// Hidden lists stay mounted under full-page records. Never let them override the foreground.
export function readingSource(
  route: AgentSource,
  published?: ReadingView,
  preview?: RecordItem,
): AgentSource {
  const { page, items } = route
  // A node question is attached to the chosen point, even if the graph selection changes.
  if (route.graphNode) {
    const node = route.graphNode
    const row = node.group
      ? undefined
      : visibleKnowledge(items).find((r) => r.id === node.id && r.kind !== 'person')
    return {
      ...route,
      page: node.page,
      item: row,
      id: row?.id,
      surface: 'details',
      view: {
        page: node.page.key,
        layout: 'Graph',
        rows: row ? [row] : [],
        summary: { selectedNode: (row?.title || node.label).slice(0, 200) },
      },
    }
  }
  if (preview && items.some((row) => row.id === preview.id)) {
    return {
      ...route,
      page: { ...page, memberTab: undefined },
      item: preview,
      id: preview.id,
      surface: 'preview',
    }
  }
  if (route.id || published?.page !== page.key || page.key === 'hiring') return route
  const focus = published.focus
  if (focus && items.some((row) => row.id === focus.id)) {
    return {
      ...route,
      item: focus,
      id: focus.id,
      surface: page.key === 'inbox' ? 'inbox' : 'details',
      view: published,
    }
  }
  return { ...route, view: published }
}

export function currentArticle({ page, view, role, example, id, item, graphNode }: AgentSource) {
  if (!role || example || id || item || graphNode || page.key !== 'blogs' || view?.page !== 'blogs') return
  return view.article?.id === page.blogArticle ? view.article : undefined
}

export function agentContext(source: AgentSource) {
  const { page, id, item, items, view, surface, graphNode } = source
  if (page.key === 'blogs' && page.blogArticle && !id && !graphNode) {
    const article = currentArticle(source)
    if (!article) return
    return {
      id: article.publisher,
      title: article.title,
      href: '#/blogs?article=' + encodeURIComponent(article.id),
      glyph: workspaceGlyphs.blogs,
      mention: article.title,
    }
  }
  // Local filters are not part of the URL, but they change what "these" refers to.
  const viewKey =
    view || surface || page.hiringView
      ? JSON.stringify([
          page.key,
          surface,
          view?.layout,
          view?.filters,
          view?.summary,
          view?.selectedClaimId,
          view?.selectedConceptId,
          view?.trace,
          graphNode?.id,
          page.onboardingId,
          page.offboardingId,
          page.hiringView,
        ])
      : undefined
  if (graphNode) {
    // Link to the profile without attaching its private fields to the question.
    const person =
      !graphNode.group && !item && items.find((row) => row.kind === 'person' && row.id === graphNode.id)
    const path = item ? routeFor(item, page) : person ? memberPath(person.id, 'Overview', false) : 'knowledge'
    return {
      id: 'Knowledge',
      title: item?.title || graphNode.label,
      href: '#/' + path,
      glyph: item ? recordGlyphs[item.kind] : workspaceGlyphs.knowledge,
      viewKey,
    }
  }
  if (!id) {
    return {
      id: page.group,
      viewKey,
      title: view && view.layout !== page.label ? page.label + ' · ' + view.layout : page.label,
      glyph: navigationGlyphs[pagePath(page)],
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
    glyph: recordGlyphs[item.kind],
    viewKey,
    title: tab === 'Overview' ? title : title + ' · ' + tab,
    href: '#/' + path,
  }
}

export function scopedRows({ page, item, items, today, view }: AgentSource) {
  if (!item) {
    if (page.key === 'blogs') return []
    if (view?.rows) {
      // Use only workspace records. A view can narrow and order them, never supply new data.
      const byId = new Map(items.map((row) => [row.id, row]))
      return [...new Set(view.rows.flatMap((row) => byId.get(row.id) ?? []))]
    }
    if (['inbox', 'integrations', 'hiring', 'search'].includes(page.key)) return []
    if (page.key === 'strategy' && page.path) return items.filter((row) => row.kind === page.strategySection)
    if (page.key === 'knowledge') return visibleKnowledge(items)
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
  if (tab === 'Access') return []
  if (tab === 'Insights')
    return reportable(items).filter(
      (r) => ['project', 'issue', 'commitment', 'service'].includes(r.kind) && r.owner === item.id,
    )
  if (tab === 'Overview') return items.filter((r) => related(item, r))
  const rows = items.filter((r) => r.people?.length === 1 && r.people[0] === item.id)
  if (tab === '1:1s') return rows.filter(isOneOnOne)
  return rows.filter((r) => r.kind === 'growth' && entryTab(r) === (tab === 'Growth' ? 'Overview' : tab))
}

export function recentRows(source: AgentSource) {
  return scopedRows(source)
    .slice()
    .sort((a, b) => b.updated - a.updated)
    .slice(0, 5)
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
  return (
    recentRows(source)
      .map((row) => identifier(row) + ' · ' + row.title)
      .join('\n') || 'No items found.'
  )
}
