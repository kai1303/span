import type { ReactNode } from 'react'
import { HealthFilter, ReviewTabs } from './ReviewControls'
import { Toolbar } from '../../collections/Toolbar'
import type { layouts } from '../../Controls'
import type { filterReviews, ReviewFilter } from './reviewFilters'

type Layout = (typeof layouts)[number]
type Filters = { query: string; status: string; health: string; filter: ReviewFilter }
export const initialFilters: Filters = { query: '', status: '', health: '', filter: 'all' }

type Props = Pick<ReturnType<typeof filterReviews>, 'tabs' | 'levels'> & {
  filters: Filters
  onChange: (filters: Filters) => void
  count: number
  total: number
  panelId: string
  layout: Layout
  show: (value: Layout) => void
  preview?: boolean
  editing: boolean
  children: ReactNode
  tools: ReactNode
}

export function ProjectFilters({
  filters,
  onChange,
  tabs,
  levels,
  count,
  total,
  panelId,
  layout,
  show,
  preview,
  editing,
  children,
  tools,
}: Props) {
  const { query, status, health, filter } = filters
  const update = (patch: Partial<Filters>) => onChange({ ...filters, ...patch })
  return (
    <>
      <ReviewTabs tabs={tabs} value={filter} onChange={(filter) => update({ filter })} disabled={editing}>
        {children}
      </ReviewTabs>
      {!preview && (
        <Toolbar
          kind="project"
          {...{ panelId, query, status, layout, show, count, total }}
          setQuery={(query) => update({ query })}
          setStatus={(status) => update({ status })}
          disabled={editing}
        >
          <HealthFilter
            levels={levels}
            value={health}
            onChange={(health) => update({ health })}
            disabled={editing}
          />
          {tools}
        </Toolbar>
      )}
    </>
  )
}
