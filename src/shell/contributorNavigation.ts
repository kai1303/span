import { extensions } from './extensions.ts'
import { GitPullRequest, Hourglass, BookOpen } from 'lucide-react'
import { pages, readRoute, type Page } from './navigation.ts'

const taskQueues: Page[] = [
  { key: 'waiting-on', label: 'Waiting on', icon: Hourglass, group: 'Workspace', kind: 'issue' },
  { key: 'pull-requests', label: 'Pull requests', icon: GitPullRequest, group: 'Workspace', kind: 'issue' },
]
const personalPages: Page[] = [
  { key: 'impact', label: 'My progress', icon: BookOpen, group: 'Workspace', kind: 'issue' },
  ...taskQueues,
]
const tasks = pages.find((p) => p.key === 'tasks')!
const taskTabs = [
  { path: tasks.key, label: 'Tasks' },
  ...taskQueues.map(({ key, label }) => ({ path: key, label })),
]

export function contributorTaskSection(path: string) {
  const selected = taskTabs.find((tab) => tab.path === path)
  if (selected) return { ...tasks, path: tasks.key, tabs: taskTabs, selected, panelId: 'ic-task-view' }
}

// Sidebar placement is independent of the domain group used by page routing.
const sections = {
  Daily: ['home', 'inbox', 'calendar', 'tasks'],
  Workspace: ['projects', 'documents', 'knowledge', 'blogs', 'action-history'],
  Planning: ['roadmap', 'risks', 'decisions', 'commitments'],
  Engineering: ['services'],
  Personal: ['impact'],
  Extensions: extensions.filter((e) => e.contributor).map((e) => e.key),
  Settings: ['integrations', 'profile'],
}

export const contributorGroups = Object.keys(sections).filter((g) => g !== 'Daily' && g !== 'Settings')

// Keep secondary destinations searchable and routable without adding sidebar rows.
const destinations = {
  ...sections,
  Daily: [...sections.Daily, 'pull-requests', 'waiting-on'],
  Engineering: [...sections.Engineering, 'deployments', 'incidents', 'insights'],
}
export const contributorPages = Object.values(destinations).flatMap((keys) =>
  keys.map((key) => {
    const page = personalPages.find((p) => p.key === key) ?? pages.find((p) => p.key === key)!
    if (key === 'services') return { ...page, label: 'Services' }
    return key === 'insights' ? { ...page, label: 'Insights' } : page
  }),
)
export const contributorKinds = new Set(
  contributorPages.filter((p) => p.key !== 'insights').map((p) => p.kind),
)

export function contributorLinks(group: string) {
  const keys = sections[group as keyof typeof sections] ?? []
  return contributorPages
    .filter((p) => keys.includes(p.key))
    .map(({ key, label, icon }) => ({ path: key, label, icon }))
}

export function contributorRoute(hash = location.hash) {
  const [path, query] = hash.split('?')
  const params = new URLSearchParams(query)
  const personal = personalPages.find((p) => '#/' + p.key === path)
  if (personal)
    return {
      page: {
        ...personal,
        impactView: personal.key === 'impact' ? (params.get('view') ?? 'journal') : undefined,
        reviewInbox: personal.key === 'pull-requests' && params.get('view') === 'reviews',
        pullFilter: params.get('pr') ?? '',
      },
      id: undefined,
    }
  const route = readRoute(hash)
  if (route.page.key === 'search') return route
  if (route.page.key === 'metrics' && new URLSearchParams(route.page.insightQuery).get('view') === 'dora')
    return { ...route, page: { ...route.page, label: 'DORA metrics' } }
  const page = contributorPages.find((p) => p.key === route.page.key)
  if (!page) return readRoute('#/home')
  return { ...route, page: { ...route.page, label: page.label, icon: page.icon } }
}
