import type { ReactNode } from 'react'
import { Button, Anchor, Dropdown, Tooltip, TooltipLink } from '../design-system/primitives'
import { Menu, Plus, ChevronDown, Ellipsis, LogOut } from 'lucide-react'
import { pagePath, peopleSection, type Page } from './navigation'
import { navigationGlyphs } from './navigationGlyphs'
import { TwoToneIcon } from '../design-system/TwoToneIcon'
import { navigationRange, insightsPath } from '../domains/insights/view'
import type { SummaryProps } from '../domains/contracts'
import { example } from '../domains/workspace/repository'
import { workspaceLink, type WorkspaceRole } from './entry'
import { contributorKinds, contributorTaskSection } from './contributorNavigation'
import { names, kinds } from '../workspace'
export function Header({
  role,
  page,
  show,
  create,
  children,
}: {
  children: ReactNode
  role: WorkspaceRole
  page: Page
  show: () => void
  create: SummaryProps['create']
}) {
  const section = role === 'ic' ? contributorTaskSection(page.key) : peopleSection(page)
  const title = section ?? page
  const path = section?.path ?? pagePath(page)
  const glyph = navigationGlyphs[path]
  const createName = page.key === 'delegation' ? 'responsibility' : names[page.kind]
  const query = page.extensionQuery ?? page.deploymentQuery ?? page.insightQuery
  const exampleMetrics =
    example && page.key === 'factory' && new URLSearchParams(query).get('view') === 'metrics'
  const dora = page.key === 'metrics' && new URLSearchParams(page.insightQuery).get('view') === 'dora'
  const home = page.key === 'home'
  const newMenu = (
    <>
      <Plus className="em-new-plus" />
      New
      <ChevronDown />
    </>
  )
  const menu = home
    ? kinds.filter(
        (k) => !['candidate', 'position', 'link'].includes(k) && (role === 'em' || contributorKinds.has(k)),
      )
    : page.key === 'strategy'
      ? (['strategy', 'objective', 'budget'] as const)
      : (['document', 'link'] as const)
  return (
    <header className="topbar line em-head">
      <Button variant="quiet" className="mobile" aria-label="Open navigation" onClick={show}>
        <Menu />
      </Button>
      {glyph ? <TwoToneIcon {...glyph} /> : <title.icon aria-hidden />}
      <Anchor href={'#/' + path + (query ? '?' + query : '')} className="clip">
        {page.key === 'insights' && role === 'em' ? 'Insights overview' : title.label}
      </Anchor>
      <div className="line end">
        {exampleMetrics && (
          <small className="em-example-note">
            <span>Offline example · Illustrative measurements</span>
            <span>Example data</span>
          </small>
        )}
        {example ? (
          <TooltipLink
            className="quiet em-example"
            href={workspaceLink(false, role)}
            aria-label="Exit example"
            hint={
              exampleMetrics ? 'Offline example · Illustrative measurements · Exit example' : 'Exit example'
            }
          >
            <LogOut aria-hidden />
            <span>Exit example</span>
          </TooltipLink>
        ) : (
          home && (
            <>
              <Anchor className="quiet em-explore" href={workspaceLink(true, role)}>
                Explore example
              </Anchor>
              <Dropdown
                label="More Home actions"
                className="quiet em-home-more"
                trigger={<Ellipsis />}
                options={[{ value: 'example', label: 'Explore example' }]}
                onSelect={() => window.location.assign(workspaceLink(true, role))}
              />
            </>
          )
        )}
        {children}
        {[
          'hiring',
          'onboarding',
          'offboarding',
          'knowledge',
          'pull-requests',
          'waiting-on',
          'impact',
          'blogs',
          'profile',
          'action-history',
        ].includes(page.key) ||
        page.group === 'Extensions' ||
        dora ||
        (role === 'ic' && page.key === 'insights') ? null : page.key === 'insights' ? (
          <Anchor
            className="pill"
            href={'#/' + insightsPath('reports', navigationRange(page.key, page.insightQuery))}
          >
            Reports
          </Anchor>
        ) : page.key === 'reports' || page.key === 'integrations' ? null : page.key === 'risks' ? (
          <Dropdown
            label="Create risk or dependency"
            className="pill"
            trigger={newMenu}
            options={[
              { value: 'Risk', label: 'New risk' },
              { value: 'Dependency', label: 'New dependency' },
            ]}
            onSelect={(category) => create('risk', { category })}
          />
        ) : home || page.key === 'documents' || page.key === 'strategy' ? (
          <Dropdown
            label="Create"
            className="pill"
            trigger={newMenu}
            options={menu.map((value) => ({
              value,
              label: value === 'budget' ? 'New budget or headcount' : 'New ' + names[value],
              icon: <Plus />,
            }))}
            onSelect={(kind) => create(kind)}
          />
        ) : (
          <Tooltip
            hint={'Create new ' + createName}
            aria-label={'New ' + createName}
            variant="pill"
            onClick={() => create(page.kind)}
          >
            <Plus />
            <span>
              New<span className="em-new-kind"> {createName}</span>
            </span>
          </Tooltip>
        )}
      </div>
    </header>
  )
}
