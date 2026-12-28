import { useReadingView } from '../readingView'
import { useId, useMemo, useState } from 'react'
import { Plus, X } from 'lucide-react'
import { Button, EmptyState } from '../design-system/primitives'
import { layouts, Records } from '../Controls'
import type { SummaryProps } from '../domains/contracts'
import { names, type Kind, type RecordItem } from '../workspace'
import { collectionRows, filterRows } from './filters'
import { ProjectReview } from '../domains/delivery/ProjectReview'
import { RecordList } from './RecordList'
import { useViewMotion } from '../design-system/useViewMotion'
import { useView } from '../design-system/Views'
import { recordFields, groupPreset } from './dimensions'
import { Toolbar, switchable } from './Toolbar'
import './collection.css'

type Props = SummaryProps & { kind: Kind; save: (r: RecordItem) => Promise<void> }
export function Collection(props: Props) {
  return <CollectionView key={props.page} {...props} />
}
function CollectionView({ page, kind, items, today, create, open, save }: Props) {
  const panelId = useId()
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState('')
  const [layout, show] = useState<(typeof layouts)[number]>('List')
  const surface = useViewMotion(layout + status)
  const [saving, setSaving] = useState(false)
  const [error, fail] = useState('')
  const rows = useMemo(() => collectionRows(page, kind, items), [page, kind, items])
  const view = useView(filterRows(rows, items, query, status), recordFields(kind, items, today), {
    choices: rows,
    groupable: layout === 'List',
  })
  useReadingView(
    page === 'projects'
      ? undefined
      : {
          page,
          layout,
          rows: view.rows,
          filters: [query && 'Search: ' + query, status && 'Status: ' + status, ...view.viewFilters].filter(
            Boolean,
          ),
        },
  )
  const name = page === 'one-on-ones' ? '1:1' : names[kind]
  async function change(row: RecordItem) {
    if (saving) return
    setSaving(true)
    fail('')
    try {
      await save(row)
    } catch (err) {
      fail(err instanceof Error ? err.message : 'Could not save. Try again.')
    } finally {
      setSaving(false)
    }
  }
  if (!rows.length)
    return (
      <EmptyState>
        <h2>{name === '1:1' ? 'Schedule a 1:1' : 'Add your first ' + name}</h2>
        <Button
          variant="primary"
          onClick={() => create(kind, page === 'one-on-ones' ? { category: '1:1', start: today } : undefined)}
        >
          <Plus />
          New {name}
        </Button>
      </EmptyState>
    )
  if (page === 'projects')
    return <ProjectReview {...{ rows, items, today, open, save, change, saving, error }} />

  const visible = view.rows
  return (
    <div className="cr-collection">
      <Toolbar
        panelId={panelId}
        {...{ kind, query, setQuery, status, setStatus, layout, show }}
        count={visible.length}
        total={rows.length}
      >
        {view.tools}
      </Toolbar>
      {error && <p role="alert">{error}</p>}
      {view.wrap(
        <div
          ref={surface}
          id={panelId}
          role={switchable(kind) ? 'tabpanel' : undefined}
          aria-label={switchable(kind) ? layout : undefined}
        >
          {!visible.length ? (
            <EmptyState>
              <h2>No matching records</h2>
              <Button
                variant="pill"
                onClick={() => {
                  view.reset()
                  setQuery('')
                  setStatus('')
                }}
              >
                <X />
                Clear filters
              </Button>
            </EmptyState>
          ) : layout === 'List' ? (
            view.grouped(
              (groupRows) => (
                <RecordList
                  rows={groupRows}
                  items={items}
                  today={today}
                  open={open}
                  change={change}
                  saving={saving}
                />
              ),
              view.display.group === 'Title'
                ? undefined
                : (field, value) => create(kind, groupPreset(field, value, today)),
            )
          ) : (
            <div className="cr-scroll" aria-busy={saving}>
              <Records layout={layout} items={visible} change={change} onOpen={open} />
            </div>
          )}
        </div>,
      )}
    </div>
  )
}
