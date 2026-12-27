import { Button, Anchor, Dropdown, Tooltip, Switcher } from '../design-system/primitives'
import { Menu, Plus, ChevronDown } from 'lucide-react'
import { pagePath, type Page } from './navigation'
import { navigationRange, insightsPath } from '../domains/insights/view'
import type { SummaryProps } from '../domains/contracts'
import { example } from '../domains/workspace/repository'
import { names, kinds } from '../workspace'
export function Header({
  page,
  show,
  create,
}: {
  page: Page
  show: () => void
  create: SummaryProps['create']
}) {
  const dora = page.key === 'metrics' && new URLSearchParams(page.insightQuery).get('view') === 'dora'
  const home = page.key === 'home'
  const menu = home
    ? kinds.filter((k) => k !== 'link')
    : page.key === 'strategy'
      ? (['strategy', 'objective', 'budget'] as const)
      : (['document', 'link'] as const)
  return (
    <header className="topbar line em-head">
      <Button variant="quiet" className="mobile" aria-label="Open navigation" onClick={show}>
        <Menu />
      </Button>
      <page.icon />
      <Anchor
        href={'#/' + pagePath(page) + (page.insightQuery ? '?' + page.insightQuery : '')}
        className="clip"
      >
        {page.key === 'insights' ? 'Insights overview' : page.label}
      </Anchor>
      {page.key === 'metrics' && (
        <Switcher
          label="Metrics view"
          options={['Library', 'DORA'] as const}
          value={dora ? 'DORA' : 'Library'}
          onChange={(v) => {
            const q = new URLSearchParams(page.insightQuery)
            q.delete('team')
            q.delete('service')
            q.delete('indicator')
            if (v === 'DORA') q.set('view', 'dora')
            else q.delete('view')
            location.hash = '/metrics' + (q.size ? '?' + q : '')
          }}
        />
      )}
      <div className="line end">
        {example ? (
          <Anchor className="quiet em-example" href="/">
            Exit example
          </Anchor>
        ) : (
          home && (
            <Anchor className="quiet" href="/?example">
              Explore example
            </Anchor>
          )
        )}
        {dora ? null : page.key === 'insights' ? (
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
            trigger={
              <>
                <Plus />
                New
                <ChevronDown />
              </>
            }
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
            trigger={
              <>
                <Plus /> New <ChevronDown />
              </>
            }
            options={menu.map((value) => ({
              value,
              label: value === 'budget' ? 'New budget or headcount' : 'New ' + names[value],
              icon: <Plus />,
            }))}
            onSelect={(kind) => create(kind)}
          />
        ) : (
          <Tooltip hint={'Create new ' + names[page.kind]} variant="pill" onClick={() => create(page.kind)}>
            <Plus />
            New {names[page.kind]}
          </Tooltip>
        )}
      </div>
    </header>
  )
}
