import { X } from 'lucide-react'
import { Button, Select, SearchField } from '../../../design-system'
import { stages } from '../../../workspace'
import { quarters } from '../objectives/filters'
import type { Filters, Portfolio } from './portfolio'

type Props = {
  index: Portfolio
  filters: Filters
  apply: (filters: Filters) => void
  units: string[]
  unit: string
  select: (unit: string) => void
  reset: () => void
  count: number
}
export function Tools({ index, filters, apply, units, unit, select, reset, count }: Props) {
  const owners = [...new Set(index.rows.map((r) => r.owner).filter((v): v is string => !!v))]
  const periods = [...new Set(index.rows.flatMap(quarters))].sort(
    (a, b) => a.slice(3).localeCompare(b.slice(3)) || a.localeCompare(b),
  )
  function filter(key: keyof Filters, label: string, options: readonly string[]) {
    return (
      <Select
        className="cr-filter"
        label={label}
        value={filters[key]}
        options={[
          { value: '', label },
          ...options.map((value) => ({
            value,
            label:
              value === '-'
                ? 'Unassigned'
                : key === 'owner' || key === 'objective'
                  ? (index.links.get(value)?.title ?? value)
                  : value,
          })),
        ]}
        onChange={(value) => apply({ ...filters, [key]: value })}
      />
    )
  }
  return (
    <div className="line st-tools">
      <SearchField
        label="Search strategy"
        value={filters.query}
        onChange={(e) => apply({ ...filters, query: e.target.value })}
      />
      {filter('period', 'All periods', periods)}
      {filter(
        'objective',
        'Objective',
        index.objectives.rows.map((r) => r.id),
      )}
      {filter('owner', 'Owner', ['-', ...owners])}
      {filter('status', 'Status', stages)}
      {units.length > 1 && (
        <Select<string>
          label="Currency"
          value={unit}
          onChange={select}
          options={units.map((value) => ({ value, label: value }))}
        />
      )}
      {Object.values(filters).some(Boolean) && (
        <Button variant="quiet" aria-label="Reset filters" onClick={reset}>
          <X />
        </Button>
      )}
      <small className="end" aria-live="polite">
        {count} of {index.rows.length}
      </small>
    </div>
  )
}
