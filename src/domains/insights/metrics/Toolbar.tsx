import { Plus } from 'lucide-react'
import { Button, Select, Dropdown, SearchField } from '../../../design-system'
import { families } from '../indicators'
import { presets } from '../presets'
import { states, defaultFilters, type Filters } from './model'
import type { InsightProps } from '../Summary'

type Props = {
  projects: string[][]
  filters: Filters
  update: (f: Filters) => void
  view: InsightProps
  total: number
  count: number
}
export function Toolbar({ projects, filters, update, view, total, count }: Props) {
  const set = (key: keyof Filters, value: string) => update({ ...filters, [key]: value })
  return (
    <div className="line im-tools">
      <SearchField
        label="Search metrics"
        value={filters.search}
        onChange={(e) => set('search', e.target.value)}
      />
      <Select
        label="Project"
        value={filters.project}
        options={[
          { value: '', label: 'All projects' },
          ...projects.map(([value, label]) => ({ value, label })),
        ]}
        onChange={(value) => set('project', value)}
        className="cr-filter"
      />
      <Select
        label="Category"
        value={filters.group}
        options={[
          { value: '', label: 'All categories' },
          ...[...families, 'Ungrouped'].map((value) => ({ value, label: value })),
        ]}
        onChange={(value) => set('group', value)}
        className="cr-filter"
      />
      <Select
        label="Target status"
        value={filters.status}
        options={[{ value: '', label: 'All statuses' }, ...states.map((value) => ({ value, label: value }))]}
        onChange={(value) => set('status', value)}
        className="cr-filter"
      />
      {Object.values(filters).some(Boolean) && (
        <Button variant="quiet" onClick={() => update(defaultFilters)}>
          Clear
        </Button>
      )}
      <small aria-live="polite">
        {count} of {total}
      </small>
      <Dropdown
        className="quiet end"
        label="Use metric template"
        trigger={
          <>
            <Plus />
            Use template
          </>
        }
        options={presets}
        onSelect={(value) => view.create('metric', presets.find((p) => p.value === value)?.fields)}
      />
    </div>
  )
}
