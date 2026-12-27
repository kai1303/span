import { Button, Select, SearchField } from '../../../design-system'
import { defaults, scores, type Filters, type HealthData } from './model'
import { pulseName } from '../overviewData'

export function Toolbar({
  filters,
  data,
  update,
}: {
  filters: Filters
  data: HealthData
  update: (f: Filters) => void
}) {
  const set = (key: keyof Filters, value: string) => update({ ...filters, [key]: value })
  return (
    <div className="line th-tools">
      <SearchField
        label="Search check-ins"
        value={filters.search}
        onChange={(e) => set('search', e.target.value)}
      />
      <Select
        label="Project"
        value={filters.project}
        options={[
          { value: '', label: 'All projects' },
          ...[...data.projects].map(([value, label]) => ({ value, label })),
        ]}
        onChange={(value) => set('project', value)}
        className="cr-filter"
      />
      <Select
        label="Dimension"
        value={filters.dimension}
        options={[
          { value: '', label: 'All dimensions' },
          ...['Morale', 'Workload', 'Clarity'].map((value) => ({ value, label: pulseName(value) })),
        ]}
        onChange={(value) => set('dimension', value)}
        className="cr-filter"
      />
      <Select
        label="Rating"
        value={filters.rating}
        options={[
          { value: '', label: 'All ratings' },
          ...scores.map((n) => ({ value: String(n), label: n + ' / 5' })),
        ]}
        onChange={(value) => set('rating', value)}
        className="cr-filter"
      />
      {Object.values(filters).some(Boolean) && (
        <Button variant="quiet" onClick={() => update(defaults)}>
          Clear filters
        </Button>
      )}
      <small className="end" role="status">
        {data.history.length} of {data.total} check-in{data.total === 1 ? '' : 's'}
      </small>
    </div>
  )
}
