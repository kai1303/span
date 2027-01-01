import { useExtensions } from './extensionPreferences'
import { contributorGroups, contributorLinks } from './contributorNavigation'
import { Anchor, Tooltip, TooltipLink } from '../design-system/primitives'
import { useState, useLayoutEffect, useRef } from 'react'
import type { RecordItem } from '../workspace'
import { DailyLinks, SidebarSection } from './SidebarSection'
import { useControlMotion } from '../design-system/motion'
import { ChevronsUpDown, Search, SquarePen } from 'lucide-react'
import { workspaceGlyphs } from '../design-system/workspaceGlyphs'
import { TwoToneIcon } from '../design-system/TwoToneIcon'
import { SpanBrand } from '../design-system/SpanBrand'
import { example } from '../domains/workspace/repository'
import { workspaceLink, type WorkspaceRole } from './entry'
import { NavigationFrame } from './NavigationFrame'
import { createKeys } from './shortcuts'
import { navigationRange } from '../domains/insights/view'
import { groups, pagePath, peopleSection, sidebarLinks, type Page } from './navigation'

export function Sidebar({
  items,
  now,
  unread,
  role,
  page,
  shown,
  close,
  search,
  create,
}: {
  items: RecordItem[]
  now: number
  unread: number
  role: WorkspaceRole
  page: Page
  shown: boolean
  close: () => void
  search: () => void
  create: () => void
}) {
  const { interactiveRow } = useControlMotion()
  const { installed } = useExtensions()
  const { collapsed, toggle } = useSidebarSections(role)
  const engineering = role === 'ic' && (page.group === 'Operations' || page.group === 'Insights')
  const active = engineering ? 'services' : (peopleSection(page)?.path ?? pagePath(page))
  const range = page.group === 'Insights' ? navigationRange(page.key, page.insightQuery) : undefined
  const sections = role === 'ic' ? contributorGroups : groups.filter((group) => group !== 'Settings')
  const links = role === 'ic' ? contributorLinks : sidebarLinks
  const middle = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const parent = middle.current
    const selected = parent?.querySelector<HTMLElement>('[aria-current]')
    if (!parent || !selected) return
    const rect = selected.getBoundingClientRect()
    const bounds = parent.getBoundingClientRect()
    if (rect.bottom > bounds.bottom || rect.top < bounds.top) selected.scrollIntoView({ block: 'nearest' })
  }, [active, shown])
  const grouped = sections.map((group) => {
    const rows = links(group).filter((link) => group !== 'Extensions' || installed(link.path))
    if (!rows.length) return null
    return (
      <SidebarSection
        key={group}
        group={group}
        links={rows}
        active={active}
        close={close}
        unread={unread}
        hidden={collapsed.includes(group)}
        toggle={role === 'em' && group === 'Workspace' ? undefined : () => toggle(group)}
        range={group === 'Insights' ? range : undefined}
      />
    )
  })
  return (
    <NavigationFrame shown={shown} close={close}>
      <div className="line identity">
        <Anchor className="line brand" href="#/home" onClick={close}>
          <SpanBrand />
        </Anchor>
        <TooltipLink
          className="quiet"
          href={workspaceLink(example)}
          aria-label={'Switch role, currently ' + role.toUpperCase()}
          hint="Switch role"
        >
          {role.toUpperCase()}
          <ChevronsUpDown />
        </TooltipLink>
        <Tooltip
          {...interactiveRow}
          variant="quiet"
          className="end"
          aria-label="Search"
          hint="Search workspace"
          shortcut={['/']}
          aria-current={page.key === 'search' ? 'page' : undefined}
          aria-keyshortcuts="/"
          onClick={search}
        >
          <Search />
        </Tooltip>
        <Tooltip
          {...interactiveRow}
          variant="icon"
          aria-label="New task"
          hint="New task"
          shortcut={createKeys.issue}
          aria-keyshortcuts="C"
          onClick={create}
        >
          <SquarePen />
        </Tooltip>
      </div>
      {role === 'ic' && <DailyLinks {...{ items, now, unread, active, close }} />}
      <div className={role === 'ic' ? 'ic-sections' : 'em-sections'} ref={middle}>
        {grouped}
      </div>
      <SidebarSection group="Settings" links={links('Settings')} active={active} close={close} />
      {role === 'em' && (
        <Anchor href="/components.html" className="navlink library-link">
          <TwoToneIcon {...workspaceGlyphs.overview} />
          Design system
        </Anchor>
      )}
    </NavigationFrame>
  )
}

function useSidebarSections(role: WorkspaceRole) {
  const key = 'span.' + role + '.sidebar.collapsed.v1'
  const [collapsed, set] = useState<string[]>(() => {
    try {
      const saved: unknown = JSON.parse(localStorage.getItem(key) ?? '[]')
      if (Array.isArray(saved))
        return saved.filter(
          (g) =>
            typeof g === 'string' &&
            (role === 'ic' ? contributorGroups : groups).includes(g) &&
            !(role === 'em' && g === 'Workspace'),
        )
    } catch {
      /* Navigation still works when browser storage is unavailable. */
    }
    return []
  })
  function toggle(group: string) {
    const next = collapsed.includes(group) ? collapsed.filter((g) => g !== group) : [...collapsed, group]
    set(next)
    try {
      localStorage.setItem(key, JSON.stringify(next))
    } catch {
      /* Retain this session's choice. */
    }
  }
  return { collapsed, toggle }
}
