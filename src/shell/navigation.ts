import {
  Server,
  Rocket,
  Siren,
  LayoutDashboard,
  House,
  Plug,
  CalendarDays,
  ListTodo,
  Users,
  Box,
  Map,
  TriangleAlert,
  Network,
  GitPullRequest,
  Handshake,
  Compass,
  Target,
  Wallet,
  ChartNoAxesCombined,
  HeartPulse,
  NotebookText,
  Files,
  type LucideIcon,
} from 'lucide-react'
import { headings, strategyPath, type Section } from '../domains/strategy/sections.ts'
import type { Kind, RecordItem } from '../workspace'
export type Page = {
  key: string
  label: string
  icon: LucideIcon
  kind: Kind
  group: string
  memberTab?: string
  insightQuery?: string
  strategySection?: Section
  path?: string
}
const group = (group: string, rows: [string, string, LucideIcon, Kind][]): Page[] =>
  rows.map(([key, label, icon, kind]) => ({ group, key, label, icon, kind }))
export const pages = [
  ...group('Workspace', [
    ['home', 'Home', House, 'issue'],
    ['calendar', 'Calendar', CalendarDays, 'meeting'],
    ['tasks', 'My tasks', ListTodo, 'issue'],
    ['documents', 'Documents', Files, 'document'],
    ['integrations', 'Integrations', Plug, 'meeting'],
  ]),
  ...group('People', [['team', 'Team', Users, 'person']]),
  ...group('Delivery', [
    ['projects', 'Projects', Box, 'project'],
    ['roadmap', 'Roadmap', Map, 'project'],
    ['risks', 'Risks & dependencies', TriangleAlert, 'risk'],
  ]),
  ...group('Operations', [
    ['services', 'Service catalog', Server, 'service'],
    ['deployments', 'Deployments', Rocket, 'deployment'],
    ['incidents', 'Incidents', Siren, 'incident'],
  ]),
  ...group('Stakeholders', [
    ['stakeholders', 'Stakeholder map', Network, 'stakeholder'],
    ['decisions', 'Decisions', GitPullRequest, 'decision'],
    ['commitments', 'Commitments', Handshake, 'commitment'],
  ]),
  ...group('Strategy', [['strategy', 'Strategy', Compass, 'strategy']]),
  ...group('Insights', [
    ['insights', 'Overview', LayoutDashboard, 'metric'],
    ['metrics', 'Engineering metrics', ChartNoAxesCombined, 'metric'],
    ['health', 'Team health', HeartPulse, 'pulse'],
    ['reports', 'Reports', NotebookText, 'report'],
  ]),
]
export const groups = [...new Set(pages.map((p) => p.group))]
const strategyLinks = [
  { path: strategyPath(), label: 'Overview', icon: LayoutDashboard },
  { path: strategyPath('objective'), label: headings.objective, icon: Target },
  { path: strategyPath('strategy'), label: headings.strategy, icon: Compass },
  { path: strategyPath('budget'), label: headings.budget, icon: Wallet },
]

export function sidebarLinks(group: string) {
  if (group === 'Strategy') return strategyLinks
  return pages.filter((p) => p.group === group).map(({ key, label, icon }) => ({ path: key, label, icon }))
}

export const commandDestinations = groups.flatMap((group) =>
  sidebarLinks(group).map(({ path, icon, label }) => ({
    key: path,
    icon,
    label: label === 'Overview' ? group + ' overview' : label,
  })),
)

export function pagePath(page: Page) {
  return page.path ?? page.key
}

export function readRoute(hash = location.hash): { page: Page; id: string | undefined } {
  const [path, query] = hash.split('?')
  const parts = path.replace(/^#\//, '').split('/')
  if (
    ['team', 'my', 'workspace'].includes(parts[0]) &&
    ['issues', 'projects', 'project', 'overview', 'documents', 'views'].includes(parts[1])
  )
    parts.shift()
  const [key, id] = parts
  const alias: Record<string, string> = {
    'one-on-ones': 'team',
    growth: 'team',
    objectives: 'strategy',
    budget: 'strategy',
    issues: 'tasks',
    overview: 'home',
    project: 'projects',
    views: 'tasks',
  }
  const page = pages.find((p) => p.key === (alias[key] ?? key)) ?? pages[0]
  if (!id && page.group === 'Insights' && query) return { page: { ...page, insightQuery: query }, id }
  const params = new URLSearchParams(query)
  if (page.key === 'strategy') {
    const tab = key === 'objectives' ? 'objective' : key === 'budget' ? 'budget' : params.get('tab')
    const strategySection = tab === 'budget' || tab === 'objective' ? tab : 'strategy'
    const focused =
      id || tab === 'initiative' || tab === 'strategy' || tab === 'objective' || tab === 'budget'
    const link = focused
      ? strategyLinks.find((link) => link.path === strategyPath(strategySection))
      : undefined
    return { page: { ...page, ...link, kind: strategySection, strategySection }, id }
  }
  if (key === 'growth' || key === 'one-on-ones') {
    if (id && key === 'growth') return { page: { ...page, kind: 'growth' }, id }
    if (id && key === 'one-on-ones') return { page: pages.find((p) => p.key === 'calendar')!, id }
    const legacy = params.get('person')
    if (!id && legacy) {
      const tab = params.get('tab')
      const memberTab = key === 'one-on-ones' ? key : tab === 'feedback' || tab === 'reviews' ? tab : 'growth'
      return { page: { ...page, memberTab }, id: legacy }
    }
  }
  if (id && (key === 'team' || key === 'stakeholders')) {
    const memberTab = params.get('tab') || undefined
    return { page: { ...page, memberTab }, id: decodeURIComponentSafe(id) }
  }
  return { page, id }
}
function decodeURIComponentSafe(id: string) {
  try {
    return decodeURIComponent(id)
  } catch {
    return id
  }
}
export function routeFor(item: RecordItem, current: Page) {
  if (item.kind === 'objective') return 'objectives/' + item.id
  if (item.kind === 'budget') return 'budget/' + item.id
  if (item.kind === 'growth') return 'growth/' + item.id
  const k = item.kind === 'link' ? 'document' : item.kind
  const canRoute = (p: Page) => !['home', 'insights', 'integrations'].includes(p.key) && p.kind === k
  const page = canRoute(current) ? current : pages.find(canRoute)!
  return page.key + '/' + item.id
}
