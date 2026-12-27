import { ChevronLeft, ChevronRight } from 'lucide-react'
import { Button, Switcher, SearchField } from '../../design-system'
import { HealthFilter, ReviewTabs } from './ReviewControls'
import type { filterReviews, ReviewFilter } from './reviewFilters'

const windows = ['All dates', '30 days', '90 days'] as const
export type WindowName = (typeof windows)[number]
export const durations = { 'All dates': undefined, '30 days': 30, '90 days': 90 }
type Filters = { query: string; health: string; filter: ReviewFilter }
export const defaults: Filters = { query: '', health: '', filter: 'all' }

type Props = {
  filters: Filters
  update: (value: Filters) => void
  result: ReturnType<typeof filterReviews>
  total: number
  range: WindowName
  navigate: (range: WindowName, offset: number) => void
  offset: number
  panelId: string
}

export function RoadmapTools({ filters, update, result, total, range, navigate, offset, panelId }: Props) {
  const fixed = range === 'All dates'
  return (
    <>
      <ReviewTabs
        tabs={result.tabs.filter((t) => t.key !== 'missing')}
        value={filters.filter}
        onChange={(filter) => update({ ...filters, filter })}
      >
        <small className="end" aria-live="polite">
          {result.visible.length} of {total} projects
        </small>
      </ReviewTabs>
      <div className="line rm-toolbar">
        <div className="line rm-filters">
          <SearchField
            placeholder="Search"
            label="Search projects"
            value={filters.query}
            onChange={(e) => update({ ...filters, query: e.target.value })}
          />
          <HealthFilter
            levels={result.levels}
            value={filters.health}
            onChange={(health) => update({ ...filters, health })}
          />
        </div>
        <div className="line end rm-period">
          <Button variant="quiet" onClick={() => navigate(fixed ? '30 days' : range, 0)}>
            Today
          </Button>
          <Button
            variant="quiet"
            aria-label="Previous period"
            disabled={fixed}
            onClick={() => navigate(range, offset - 1)}
          >
            <ChevronLeft />
          </Button>
          <Button
            variant="quiet"
            aria-label="Next period"
            disabled={fixed}
            onClick={() => navigate(range, offset + 1)}
          >
            <ChevronRight />
          </Button>
          <Switcher
            label="Planning window"
            panelId={panelId}
            options={windows}
            value={range}
            onChange={(value) => navigate(value, 0)}
          />
        </div>
      </div>
    </>
  )
}
