import {
  Search,
  Server,
  Rocket,
  Siren,
  LayoutDashboard,
  House,
  History,
  Rss,
  Inbox,
  Puzzle,
  CalendarDays,
  ListTodo,
  UserRound,
  Users,
  Route,
  BriefcaseBusiness,
  ClipboardCheck,
  UserRoundMinus,
  UserRoundCheck,
  Box,
  Map,
  Gauge,
  TriangleAlert,
  Network,
  Signpost,
  Handshake,
  Compass,
  Target,
  Wallet,
  ChartNoAxesCombined,
  HeartPulse,
  NotebookText,
  Files,
  Waypoints,
  type LucideIcon,
} from 'lucide-react'
import { headings, strategyPath, type Section } from '../domains/strategy/sections.ts'
import type { Kind, RecordItem } from '../workspace'
import { extensions } from './extensions.ts'
export type Page = {
  blogArticle?: string
  blogTopic?: string
  impactView?: string
  reviewInbox?: boolean
  pullFilter?: string
  extensionQuery?: string
  repositorySettings?: boolean
  key: string
  label: string
  icon: LucideIcon
  kind: Kind
  group: string
  inboxId?: string
  onboardingId?: string
  offboardingId?: string
  hiringView?:
    'rules' | 'screening' | 'pipeline' | 'insights' | 'overview' | 'positions' | 'candidates' | 'interviews'
  memberTab?: string
  knowledgeNode?: string
  knowledgeReview?: boolean
  incidentTraceId?: string
  topologyQuery?: string
  serviceQuery?: string
  deploymentQuery?: string
  insightQuery?: string
  strategySection?: Section
  path?: string
}
const group = (group: string, rows: [string, string, LucideIcon, Kind][]): Page[] =>
  rows.map(([key, label, icon, kind]) => ({ group, key, label, icon, kind }))
export const searchPage: Page = {
  group: 'Workspace',
  key: 'search',
  label: 'Search',
  icon: Search,
  kind: 'issue',
}
export const pages = [
  ...group('Workspace', [
    ['home', 'Home', House, 'issue'],
    ['inbox', 'Inbox', Inbox, 'issue'],
    ['calendar', 'Calendar', CalendarDays, 'meeting'],
    ['tasks', 'My tasks', ListTodo, 'issue'],
    ['documents', 'Documents', Files, 'document'],
    ['knowledge', 'Knowledge', Waypoints, 'document'],
    ['blogs', 'Tech blogs', Rss, 'link'],
    ['action-history', 'Action history', History, 'issue'],
    ['integrations', 'Integrations', Puzzle, 'meeting'],
    ['profile', 'Profile', UserRound, 'issue'],
  ]),
  ...group('People', [
    ['team', 'Team', Users, 'person'],
    ['hiring', 'Hiring', BriefcaseBusiness, 'candidate'],
    ['onboarding', 'Onboarding', ClipboardCheck, 'person'],
    ['offboarding', 'Offboarding', UserRoundMinus, 'person'],
    ['delegation', 'Delegation', UserRoundCheck, 'delegation'],
  ]),
  ...group('Delivery', [
    ['projects', 'Projects', Box, 'project'],
    ['roadmap', 'Roadmap', Map, 'project'],
    ['capacity', 'Capacity planning', Gauge, 'issue'],
    ['risks', 'Risks & dependencies', TriangleAlert, 'risk'],
  ]),
  ...group('Operations', [
    ['services', 'Service catalog', Server, 'service'],
    ['deployments', 'Deployments', Rocket, 'deployment'],
    ['incidents', 'Incidents', Siren, 'incident'],
  ]),
  ...group(
    'Extensions',
    extensions.map(({ key, label, icon }) => [key, label, icon, 'service']),
  ),
  ...group('Stakeholders', [
    ['stakeholders', 'Stakeholder map', Network, 'stakeholder'],
    ['decisions', 'Decisions', Signpost, 'decision'],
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
export const groups = [...new Set(pages.map((p) => p.group)), 'Settings']
export const teamInsightsPath = 'team?view=insights'
const overview = {
  path: 'team',
  label: 'Overview',
  icon: Users,
  tabs: [
    { path: 'team', label: 'Directory', icon: Users },
    { path: 'delegation', label: 'Responsibilities', icon: UserRoundCheck },
    { path: teamInsightsPath, label: 'Insights', icon: ChartNoAxesCombined },
  ],
}
const lifecycle = {
  path: 'hiring',
  label: 'Lifecycle',
  icon: Route,
  tabs: pages
    .filter((p) => ['hiring', 'onboarding', 'offboarding'].includes(p.key))
    .map(({ key, label, icon }) => ({ path: key, label, icon })),
}
const peopleLinks = [overview, lifecycle]
export function peopleSection(page: Page) {
  if (page.group === 'People')
    return peopleLinks.find((link) => link.tabs.some((tab) => tab.path === pagePath(page)))
}
const strategyLinks = [
  { path: strategyPath(), label: 'Overview', icon: LayoutDashboard },
  { path: strategyPath('objective'), label: headings.objective, icon: Target },
  { path: strategyPath('strategy'), label: headings.strategy, icon: Compass },
  { path: strategyPath('budget'), label: headings.budget, icon: Wallet },
]

export function sidebarLinks(group: string) {
  if (group === 'People') return peopleLinks
  if (group === 'Strategy') return strategyLinks
  return pages
    .filter((p) => (p.key === 'profile' ? 'Settings' : p.group) === group)
    .map(({ key, label, icon }) => ({ path: key, label, icon }))
}

const peopleCommands: Record<string, string> = {
  team: 'People overview',
  hiring: 'Lifecycle · Hiring',
  [teamInsightsPath]: 'Team insights',
}
export const commandDestinations = groups.flatMap((group) => {
  const links = group === 'People' ? peopleLinks.flatMap((link) => link.tabs) : sidebarLinks(group)
  return links.map(({ path, icon, label }) => ({
    key: path,
    icon,
    label: peopleCommands[path] ?? (label === 'Overview' ? group + ' overview' : label),
  }))
})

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
  if (key === 'search') return { page: searchPage, id: undefined }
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
  if (page.key === 'profile' || page.key === 'action-history') return { page, id: undefined }
  const params = new URLSearchParams(query)
  if (key === 'team' && !id && params.get('view') === 'insights')
    return { page: { ...page, path: teamInsightsPath, label: 'Team insights' }, id }
  if (key === 'blogs')
    return {
      page: {
        ...page,
        blogTopic: params.get('topic') || undefined,
        blogArticle: params.get('article') || undefined,
      },
      id: undefined,
    }
  if (key === 'factory' && !id && params.get('settings') === 'repositories' && !params.has('run'))
    return readRoute('#/integrations?view=repositories')
  if (key === 'integrations' && !id && params.get('view') === 'repositories')
    return { page: { ...page, repositorySettings: true }, id }
  if (key === 'knowledge' && !id && params.get('view') === 'review')
    return { page: { ...page, knowledgeReview: true }, id }
  if (key === 'knowledge' && !id && params.get('node'))
    return { page: { ...page, knowledgeNode: params.get('node')! }, id }
  if (key === 'infrastructure' && params.get('view') === 'topology') {
    const incidentTraceId = params.get('incident') || undefined
    params.delete('incident')
    return {
      page: { ...page, extensionQuery: query, topologyQuery: params.toString(), incidentTraceId },
      id: undefined,
    }
  }
  if (page.group === 'Extensions') return { page: { ...page, extensionQuery: query }, id: undefined }
  if (key === 'hiring' && id === 'position' && parts[2])
    return {
      page: {
        ...page,
        kind: 'position',
        ...(new URLSearchParams(query).get('view') === 'rules' ? { hiringView: 'rules' as const } : {}),
      },
      id: parts[2],
    }
  if (page.key === 'inbox' && id)
    return { page: { ...page, inboxId: decodeURIComponentSafe(id) }, id: undefined }
  if (id && page.key === 'services' && query) return { page: { ...page, serviceQuery: query }, id }
  if (!id && page.key === 'deployments' && query) return { page: { ...page, deploymentQuery: query }, id }
  if (!id && page.group === 'Insights' && query) return { page: { ...page, insightQuery: query }, id }
  if (
    page.key === 'knowledge' &&
    !id &&
    (params.get('incident') || params.get('domain') === 'Infrastructure')
  ) {
    const incidentTraceId = params.get('incident') || undefined
    params.delete('incident')
    const topologyQuery = params.get('domain') === 'Infrastructure' ? params.toString() : undefined
    return { page: { ...page, incidentTraceId, topologyQuery }, id }
  }
  if (key === 'offboarding' && id) return { page: { ...page, offboardingId: id }, id: undefined }
  if (key === 'onboarding' && id) return { page: { ...page, onboardingId: id }, id: undefined }
  if (key === 'hiring') {
    const view = params.get('view')
    if (
      view === 'screening' ||
      view === 'pipeline' ||
      view === 'insights' ||
      view === 'overview' ||
      view === 'positions' ||
      view === 'candidates' ||
      view === 'interviews'
    )
      return { page: { ...page, hiringView: view }, id }
  }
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
  if (item.kind === 'position') return 'hiring/position/' + item.id
  if (item.kind === 'candidate') return 'hiring/' + item.id
  if (item.kind === 'objective') return 'objectives/' + item.id
  if (item.kind === 'budget') return 'budget/' + item.id
  if (item.kind === 'growth') return 'growth/' + item.id
  const k = item.kind === 'link' ? 'document' : item.kind
  const canRoute = (p: Page) =>
    ![
      'home',
      'inbox',
      'pull-requests',
      'waiting-on',
      'impact',
      'search',
      'profile',
      'action-history',
      'capacity',
      'insights',
      'knowledge',
      'integrations',
      'onboarding',
      'offboarding',
    ].includes(p.key) && p.kind === k
  const page = canRoute(current) ? current : pages.find(canRoute)!
  return page.key + '/' + item.id
}
