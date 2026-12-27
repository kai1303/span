import { BookOpen, Columns3, List, SlidersHorizontal, X } from 'lucide-react'
import { Select, Switcher, ViewTabs, SearchField, Tooltip } from '../../../design-system'
import { stages, type RecordItem } from '../../../workspace'
import {
  layouts,
  type Layout,
  type DecisionIndex,
  type Filters,
  type Scope,
  type decisionTabs,
} from './decisions'

type Props = {
  index: DecisionIndex
  panelId: string
  layout: Layout
  show: (layout: Layout) => void
  scope: Scope
  choose: (scope: Scope) => void
  filters: Filters
  apply: (filters: Filters) => void
  result: { tabs: ReturnType<typeof decisionTabs>; visible: RecordItem[] }
  total: number
  reset: () => void
  advanced: boolean
  toggle: () => void
  filtered: boolean
}
const icons = { List: <List />, Board: <Columns3 />, 'Decision log': <BookOpen /> }

export function DecisionTools({
  index,
  layout,
  show,
  panelId,
  filters,
  apply,
  scope,
  choose,
  result,
  total,
  reset,
  advanced,
  toggle,
  filtered,
}: Props) {
  const log = layout === 'Decision log'
  const count = (
    <small className="end" aria-live="polite">
      {result.visible.length} of {total}
    </small>
  )
  function relation(key: 'owner' | 'project', label: string) {
    const choices = new Map<string, RecordItem>()
    for (const row of index.details.values()) {
      const record = row[key]
      if (record) choices.set(record.id, record)
    }
    return (
      <Select
        className="cr-filter"
        label={'Filter ' + key}
        value={filters[key]}
        options={[
          { value: '', label },
          { value: '-', label: key === 'owner' ? 'Unassigned' : 'No project' },
          ...[...choices.values()]
            .sort((a, b) => a.title.localeCompare(b.title))
            .map((r) => ({ value: r.id, label: r.title })),
        ]}
        onChange={(value) => apply({ ...filters, [key]: value })}
      />
    )
  }
  return (
    <>
      {log ? (
        <div className="line dc-log-title">
          <BookOpen />
          <h2>Decision log</h2>
          {count}
        </div>
      ) : (
        <ViewTabs label="Decision filters" value={scope} tabs={result.tabs} onChange={choose}>
          {count}
        </ViewTabs>
      )}
      <div className="line dc-tools">
        <SearchField
          label="Search decisions"
          value={filters.query}
          onChange={(e) => apply({ ...filters, query: e.target.value })}
        />
        {relation('owner', 'Owner')}
        {relation('project', 'Project')}
        {!log && (
          <Select
            className="cr-filter"
            label="Filter status"
            value={filters.status}
            options={[{ value: '', label: 'Status' }, ...stages.map((value) => ({ value, label: value }))]}
            onChange={(status) => apply({ ...filters, status })}
          />
        )}
        <Tooltip
          variant="quiet"
          aria-label="More filters and display options"
          hint="More filters and display options"
          aria-expanded={advanced}
          onClick={toggle}
        >
          <SlidersHorizontal />
        </Tooltip>
        {filtered && (
          <Tooltip variant="quiet" aria-label="Reset filters" hint="Reset filters" onClick={reset}>
            <X />
          </Tooltip>
        )}
        <Switcher
          label="Layout"
          options={layouts}
          className="end"
          compact
          value={layout}
          onChange={show}
          panelId={panelId}
          icon={(name) => icons[name]}
        />
      </div>
    </>
  )
}
