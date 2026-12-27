import { CalendarDays, Columns3, List, SlidersHorizontal, X } from 'lucide-react'
import { Select, Switcher, ViewTabs, SearchField, Tooltip } from '../../../design-system'
import { stages, type RecordItem } from '../../../workspace'
import {
  layouts,
  type Layout,
  type CommitmentIndex,
  type Filters,
  type Scope,
  type tabsFor,
} from './commitments'

type Props = {
  index: CommitmentIndex
  filters: Filters
  apply: (patch: Partial<Filters>) => void
  scope: Scope
  choose: (scope: Scope) => void
  layout: Layout
  show: (layout: Layout) => void
  tabs: ReturnType<typeof tabsFor>
  count: number
  panelId: string
  advanced: boolean
  toggle: () => void
  reset?: () => void
}
const icons = { List: <List />, Board: <Columns3 />, Calendar: <CalendarDays /> }
export function CommitmentTools({
  index,
  filters,
  apply,
  scope,
  choose,
  layout,
  show,
  tabs,
  count,
  panelId,
  advanced,
  toggle,
  reset,
}: Props) {
  function filter(key: Exclude<keyof Filters, 'query'>, label: string, empty?: string) {
    const records = new Map<string, RecordItem>()
    for (const row of index.details.values()) {
      if (key === 'status') break
      const linked = key === 'stakeholder' ? row.stakeholders : [row[key]]
      for (const item of linked) if (item) records.set(item.id, item)
    }
    const options = [...records.values()].sort((a, b) => a.title.localeCompare(b.title))
    const title = records.get(filters[key])?.title || (filters[key] === '-' ? empty : filters[key]) || label
    return (
      <Select
        className="cr-filter"
        label={'Filter ' + key}
        value={filters[key]}
        options={[
          { value: '', label },
          ...(empty ? [{ value: '-', label: empty }] : []),
          ...(key === 'status'
            ? stages.map((value) => ({ value, label: value }))
            : options.map((r) => ({ value: r.id, label: r.title }))),
        ]}
        onChange={(value) => apply({ [key]: value })}
        title={title}
      />
    )
  }
  return (
    <>
      <ViewTabs label="Commitment filters" value={scope} tabs={tabs} onChange={choose}>
        <small className="end" aria-live="polite">
          {count} of {index.rows.length}
        </small>
      </ViewTabs>
      <div className="line dc-tools">
        <SearchField
          label="Search commitments"
          placeholder="Search"
          value={filters.query}
          onChange={(e) => apply({ query: e.target.value })}
        />
        <div className="line cm-filters">
          {filter('owner', 'Owner', 'Unassigned')}
          {filter('stakeholder', 'Stakeholder', 'No stakeholder')}
          {filter('project', 'Project', 'No project')}
          {filter('status', 'Status')}
        </div>
        <Tooltip
          variant="quiet"
          aria-expanded={advanced}
          aria-label="More filters and display options"
          hint="More filters and display options"
          onClick={toggle}
        >
          <SlidersHorizontal />
        </Tooltip>
        {reset && (
          <Tooltip variant="quiet" aria-label="Reset filters" hint="Reset filters" onClick={reset}>
            <X />
          </Tooltip>
        )}
        <Switcher
          compact
          className="end"
          label="Layout"
          options={layouts}
          panelId={panelId}
          value={layout}
          onChange={show}
          icon={(name) => icons[name]}
        />
      </div>
    </>
  )
}
