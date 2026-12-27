import { Network, X } from 'lucide-react'
import { Button, LayoutIcon, type MenuOption, Select, Switcher, SearchField } from '../../../design-system'
import { stages, type RecordItem } from '../../../workspace'
import { exposure } from '../policy'
import { ReviewTabs } from '../ReviewControls'
import { type filterRisks, initial, layouts, type RiskFilters, type RiskLayout } from './riskFilters'
import type { RiskRow } from './riskReview'

type Props = {
  filters: RiskFilters
  update: (next: RiskFilters) => void
  layout: RiskLayout
  show: (value: RiskLayout) => void
  panelId: string
  result: ReturnType<typeof filterRisks>
  rows: RiskRow[]
}

function choices(records: (RecordItem | undefined)[]) {
  const labels = new Map<string, string>()
  for (const item of records) if (item) labels.set(item.id, item.title)
  return [...labels].sort((a, b) => a[1].localeCompare(b[1])).map(([value, label]) => ({ value, label }))
}

export function RiskTools({ filters, update, layout, show, panelId, result, rows }: Props) {
  const apply = (patch: Partial<RiskFilters>) => update({ ...filters, ...patch })
  const select = (
    name: 'severity' | 'project' | 'owner' | 'status',
    label: string,
    options: MenuOption[],
  ) => (
    <Select
      className="cr-filter"
      label={'Filter ' + name}
      value={filters[name]}
      options={[{ value: '', label }, ...options]}
      onChange={(value) => {
        if (name === 'status' && (value === 'Completed' || value === 'Canceled'))
          apply({ status: value, scope: 'all' })
        else apply({ [name]: value })
      }}
    />
  )
  return (
    <>
      <ReviewTabs
        label="Risk review filters"
        tabs={result.tabs}
        value={filters.scope}
        onChange={(scope) => apply({ scope })}
      >
        <small className="end" aria-live="polite">
          {result.visible.length} of {result.total}
        </small>
      </ReviewTabs>
      <div className="line rk-tools">
        <SearchField
          placeholder="Search"
          label="Search risks and dependencies"
          value={filters.query}
          onChange={(e) => apply({ query: e.target.value })}
        />
        {select(
          'severity',
          'Severity',
          exposure.map((value) => ({ value, label: value })),
        )}
        {select('project', 'Project', [
          { value: '-', label: 'Unassigned' },
          ...choices(rows.flatMap((r) => [r.project, r.upstream])),
        ])}
        {select('owner', 'Owner', [
          { value: '-', label: 'Unassigned' },
          ...choices(rows.map((r) => r.owner)),
        ])}
        {select(
          'status',
          'Status',
          stages.map((value) => ({ value, label: value })),
        )}
        {(filters.query || filters.owner || filters.project || filters.severity || filters.status) && (
          <Button variant="quiet" aria-label="Reset filters" onClick={() => update(initial)}>
            <X />
          </Button>
        )}
        <Switcher
          compact
          className="end"
          label="Layout"
          options={layouts}
          value={layout}
          onChange={show}
          panelId={panelId}
          icon={(name) => (name === 'Dependency map' ? <Network /> : <LayoutIcon name={name} />)}
        />
      </div>
    </>
  )
}
