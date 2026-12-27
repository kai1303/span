import { useId, useMemo, useState } from 'react'
import { Grid2X2, List, Plus, X } from 'lucide-react'
import { Button, Select, Switcher, useViewMotion, EmptyState, SearchField } from '../../design-system'
import type { SummaryProps } from '../contracts'
import { ReviewTabs } from '../delivery/ReviewControls'
import { engagementMap } from './domain'
import { filterStakeholders, initial, stakeholderDirectory, type Filters } from './directory'
import { StakeholderRows } from './StakeholderRows'
import './directory.css'

export function StakeholderPage({ items, today, now, open, create }: SummaryProps & { now: Date }) {
  const panelId = useId()
  const [filters, setFilters] = useState(initial)
  const [layout, show] = useState<'Map' | 'List'>('Map')
  const surface = useViewMotion(layout + filters.scope + filters.group)
  const directory = useMemo(() => stakeholderDirectory(items, today, now), [items, today, now])
  const { tabs, visible } = filterStakeholders(directory, filters)
  const total = directory.people.length
  const apply = (patch: Partial<Filters>) => setFilters({ ...filters, ...patch })
  const clear = () => setFilters(initial)
  if (!total)
    return (
      <EmptyState>
        <h2>Add your first stakeholder</h2>
        <Button variant="primary" onClick={() => create('stakeholder')}>
          <Plus />
          New stakeholder
        </Button>
      </EmptyState>
    )
  return (
    <div className="pr-review sh-directory">
      <ReviewTabs
        label="Stakeholder filters"
        tabs={tabs}
        value={filters.scope}
        onChange={(scope) => apply({ scope })}
      >
        <small className="end" aria-live="polite">
          {visible.length} of {total}
        </small>
      </ReviewTabs>
      <div className="line sh-tools">
        <SearchField
          placeholder="Search stakeholders"
          label="Search stakeholders"
          value={filters.query}
          onChange={(e) => apply({ query: e.target.value })}
        />
        <Select
          className="cr-filter"
          label="Filter engagement"
          value={filters.group}
          options={[
            { value: '', label: 'All groups' },
            ...engagementMap.map(({ label }) => ({ label, value: label })),
            { value: 'Unassessed', label: 'Unassessed' },
          ]}
          onChange={(group) => apply({ group })}
        />
        {(filters.query || filters.group || filters.scope !== 'all') && (
          <Button variant="quiet" aria-label="Reset filters" onClick={clear}>
            <X />
          </Button>
        )}
        <Switcher
          compact
          className="end"
          label="Layout"
          options={['Map', 'List'] as const}
          value={layout}
          onChange={show}
          panelId={panelId}
          icon={(name) => (name === 'Map' ? <Grid2X2 /> : <List />)}
        />
      </div>
      <div ref={surface} id={panelId} role="tabpanel" aria-label={layout}>
        {visible.length ? (
          <StakeholderRows {...{ today, open, layout }} people={visible} details={directory.details} />
        ) : (
          <EmptyState>
            <h2>No matching stakeholders</h2>
            <Button variant="pill" onClick={clear}>
              <X />
              Clear filters
            </Button>
          </EmptyState>
        )}
      </div>
    </div>
  )
}
