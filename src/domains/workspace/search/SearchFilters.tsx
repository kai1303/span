import { ListFilter, X } from 'lucide-react'
import { Button, Popover, Select } from '../../../design-system/primitives'
import { fields, type Field, type Choice, type Filters } from './query'

type Props = { filters: Filters; choices: Choice[]; change: (patch: Partial<Filters>) => void }

export function SearchFilters({ filters, choices, change }: Props) {
  const keys = Object.keys(fields) as Field[]
  const active = keys.filter((field) => filters[field])
  return (
    <>
      <Popover
        label="Filter results"
        align="end"
        trigger={
          <>
            <ListFilter /> Filter
          </>
        }
      >
        {() =>
          keys.map((field) => {
            const options = choices.filter((c) => c.field === field)
            if (!options.length && !filters[field]) return null
            return (
              <div key={field} className="ds-panel-row ws-filter">
                {fields[field]}
                <Select
                  label={fields[field]}
                  value={filters[field]}
                  options={[{ value: '', label: 'All' }, ...options]}
                  onChange={(value) => change({ [field]: value })}
                />
              </div>
            )
          })
        }
      </Popover>
      {active.map((field) => {
        const label =
          choices.find((c) => c.field === field && c.value === filters[field])?.label ?? fields[field]
        return (
          <Button
            key={field}
            variant="pill"
            aria-label={'Remove ' + fields[field] + ' filter ' + label}
            onClick={() => change({ [field]: '' })}
          >
            <span className="clip">{label}</span>
            <X />
          </Button>
        )
      })}
    </>
  )
}
