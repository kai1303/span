import { pages, readRoute } from './navigation.ts'

const sections = {
  Workspace: ['home', 'inbox', 'calendar', 'tasks', 'documents', 'knowledge', 'integrations'],
  Delivery: ['projects', 'roadmap', 'risks', 'decisions', 'commitments', 'insights'],
  Operations: ['services', 'deployments', 'incidents'],
}

export const contributorGroups = Object.keys(sections)
export const contributorPages = Object.values(sections).flatMap((keys) =>
  keys.map((key) => {
    const page = pages.find((p) => p.key === key)!
    return key === 'insights' ? { ...page, label: 'Insights' } : page
  }),
)
export const contributorKinds = new Set(
  contributorPages.filter((p) => p.key !== 'insights').map((p) => p.kind),
)

export function contributorLinks(group: string) {
  const keys = sections[group as keyof typeof sections]
  return contributorPages
    .filter((p) => keys.includes(p.key))
    .map(({ key, label, icon }) => ({ path: key, label, icon }))
}

export function contributorRoute(hash = location.hash) {
  const route = readRoute(hash)
  if (route.page.key === 'search') return route
  if (route.page.key === 'metrics' && new URLSearchParams(route.page.insightQuery).get('view') === 'dora')
    return { ...route, page: { ...route.page, label: 'DORA metrics' } }
  const page = contributorPages.find((p) => p.key === route.page.key)
  if (!page) return readRoute('#/home')
  return { ...route, page: { ...route.page, label: page.label } }
}
