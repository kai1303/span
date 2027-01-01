import type { ReactNode } from 'react'
import { ViewTabs } from '../design-system/Views'
import { contributorTaskSection } from './contributorNavigation'
import type { WorkspaceRole } from './entry'
import { pagePath, peopleSection, type Page } from './navigation'

export function sectionViews(role: WorkspaceRole, page: Page, counts?: Record<string, number>) {
  if (role === 'em' && page.key === 'metrics') {
    const query = new URLSearchParams(page.insightQuery)
    return {
      panelId: 'metrics-view',
      label: 'Metrics view',
      tabs: ['Library', 'DORA'].map((key) => ({ key, label: key })),
      value: query.get('view') === 'dora' ? 'DORA' : 'Library',
      path: (view: string) => {
        const next = new URLSearchParams(query)
        next.delete('team')
        next.delete('service')
        next.delete('indicator')
        if (view === 'DORA') next.set('view', 'dora')
        else next.delete('view')
        return 'metrics' + (next.size ? '?' + next : '')
      },
    }
  }

  const section = role === 'ic' ? contributorTaskSection(page.key) : peopleSection(page)
  if (!section) return
  return {
    panelId: 'panelId' in section ? section.panelId : 'people-' + section.path,
    label: role === 'ic' ? section.label : 'People ' + section.label,
    tabs: section.tabs.map(({ path, label }) => ({ key: path, label, count: counts?.[path] })),
    value: pagePath(page),
    path: (path: string) => path,
  }
}

export function SectionViews({
  section,
  children,
}: {
  section: ReturnType<typeof sectionViews>
  children: ReactNode
}) {
  if (!section) return children
  const { tabs, value, label, panelId } = section
  return (
    <>
      <ViewTabs
        {...{ tabs, value, label, panelId }}
        onChange={(key) => {
          if (key !== value) location.hash = '/' + section.path(key)
        }}
      />
      <div key={value} id={panelId} role="tabpanel" aria-label={tabs.find((tab) => tab.key === value)?.label}>
        {children}
      </div>
    </>
  )
}
