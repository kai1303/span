import type { ReactNode } from 'react'
import { ListFilter } from 'lucide-react'
import { Select, LayoutIcon, Switcher, SearchField } from '../design-system/primitives'
import { layouts } from '../Controls'
import { stages, type Kind } from '../workspace'
import { hasWorkflow } from './filters'

export const switchable = (kind: Kind) =>
  ['issue', 'project', 'risk', 'commitment', 'decision', 'strategy', 'objective'].includes(kind)
type Layout = (typeof layouts)[number]
type Props = {
  children?: ReactNode
  panelId: string
  disabled?: boolean
  kind: Kind
  query: string
  setQuery: (value: string) => void
  status: string
  setStatus: (value: string) => void
  layout: Layout
  show: (value: Layout) => void
  count: number
  total: number
}
export function ListSearch({ disabled, query, setQuery }: Pick<Props, 'disabled' | 'query' | 'setQuery'>) {
  return (
    <SearchField
      disabled={disabled}
      label="Search this list"
      data-find-in-view
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || e.nativeEvent.isComposing) return
        e.preventDefault()
        setQuery('')
        e.currentTarget.blur()
      }}
      placeholder="Search"
      value={query}
      onChange={(e) => setQuery(e.target.value)}
    />
  )
}

export function Toolbar({
  kind,
  query,
  setQuery,
  status,
  setStatus,
  layout,
  show,
  count,
  total,
  disabled,
  panelId,
  children,
}: Props) {
  return (
    <div className="line cr-tools">
      <ListSearch {...{ query, setQuery, disabled }} />
      {hasWorkflow(kind) && (
        <Select
          className="cr-filter"
          label="Filter status"
          value={status}
          options={[
            { value: '', label: 'All statuses' },
            ...stages.map((value) => ({ value, label: value })),
          ]}
          onChange={setStatus}
          disabled={disabled}
          triggerIcon={<ListFilter />}
        />
      )}
      {children}
      <small aria-live="polite">
        {count} of {total}
      </small>
      {switchable(kind) && (
        <Switcher
          compact
          panelId={panelId}
          className="end"
          label="Layout"
          value={layout}
          options={layouts}
          onChange={show}
          disabled={disabled}
          icon={(name) => <LayoutIcon name={name} />}
        />
      )}
    </div>
  )
}
