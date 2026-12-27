import { Button, Anchor, Collapse, Panel, Tooltip } from '../design-system/primitives'
import { useId, useState } from 'react'
import { motion } from 'motion/react'
import { useControlMotion } from '../design-system/motion'
import { PanelsTopLeft, ChevronRight, Search, SquarePen } from 'lucide-react'
import { SpanBrand } from '../design-system/SpanBrand'
import { NavigationFrame } from './NavigationFrame'
import { menuKeys, createKeys } from './shortcuts'
import { navigationRange, insightsPath } from '../domains/insights/view'
import { groups, pagePath, sidebarLinks, type Page } from './navigation'
export function Sidebar({
  page,
  shown,
  close,
  search,
  create,
}: {
  page: Page
  shown: boolean
  close: () => void
  search: () => void
  create: () => void
}) {
  const { reduced, transition } = useControlMotion()
  const groupId = useId()
  const range = page.group === 'Insights' ? navigationRange(page.key, page.insightQuery) : undefined
  const [collapsed, toggle] = useState<string[]>([])
  return (
    <NavigationFrame shown={shown} close={close}>
      <div className="line identity">
        <Anchor className="line brand" href="#/home" onClick={close}>
          <SpanBrand />
        </Anchor>
        <Tooltip
          variant="quiet"
          className="end"
          aria-label="Search"
          hint="Command menu"
          shortcut={menuKeys()}
          aria-keyshortcuts="Meta+K Control+K"
          onClick={search}
        >
          <Search />
        </Tooltip>
        <Tooltip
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
      {groups.map((g) => {
        const hidden = collapsed.includes(g)
        return (
          <Panel className="section" key={g} role="group" aria-label={g}>
            {g !== 'Workspace' && (
              <Button
                className="line section-title"
                aria-expanded={!hidden}
                onClick={() => toggle(hidden ? collapsed.filter((c) => c !== g) : [...collapsed, g])}
              >
                {g}
                <motion.span
                  initial={false}
                  animate={{ rotate: hidden ? 0 : 90 }}
                  transition={transition}
                  aria-hidden
                >
                  <ChevronRight />
                </motion.span>
              </Button>
            )}
            <Collapse open={!hidden}>
              {sidebarLinks(g).map((p) => (
                <Anchor
                  key={p.path}
                  className="navlink"
                  aria-current={pagePath(page) === p.path ? 'page' : undefined}
                  href={'#/' + (g === 'Insights' && range ? insightsPath(p.path, range) : p.path)}
                  onClick={close}
                >
                  {pagePath(page) === p.path && (
                    <motion.span
                      className="ds-selection"
                      aria-hidden
                      layoutId={reduced ? undefined : groupId + g}
                      transition={transition}
                    />
                  )}
                  <p.icon />
                  {p.label}
                </Anchor>
              ))}
            </Collapse>
          </Panel>
        )
      })}
      <Anchor href="/components.html" className="navlink library-link">
        <PanelsTopLeft />
        Design system
      </Anchor>
    </NavigationFrame>
  )
}
