import { AnimatePresence } from 'motion/react'
import { Fragment, useId, useMemo, useRef, useState } from 'react'
import { Plus, X } from 'lucide-react'
import { TwoToneIcon } from '../../../design-system/TwoToneIcon'
import { workspaceGlyphs } from '../../../design-system/workspaceGlyphs'
import { Button, useView, useViewMotion, EmptyState } from '../../../design-system'
import type { RecordItem } from '../../../workspace'
import type { SummaryProps } from '../../contracts'
import { riskRegister } from './riskReview'
import { filterRisks, initial, sortRisks, type RiskLayout, type Sort } from './riskFilters'
import { RiskTools } from './RiskTools'
import { RiskList } from './RiskList'
import { RiskBoard } from './RiskBoard'
import { DependencyMap } from './DependencyMap'
import { RiskPanel } from './RiskPanel'
import './risk-page.css'

type Props = SummaryProps & { save: (item: RecordItem) => Promise<void> }
export function RiskPage({ items, today, open, create, edit, save }: Props) {
  const panelId = useId()
  const [filters, setFilters] = useState(initial)
  const [layout, setLayout] = useState<RiskLayout>('List')
  const [sort, order] = useState<Sort>({ key: 'severity', descending: true })
  const surface = useViewMotion(layout + filters.scope)
  const [selected, select] = useState<string>()
  const [busy, setBusy] = useState(false)
  const [error, fail] = useState('')
  const trigger = useRef<HTMLButtonElement | null>(null)
  const rows = useMemo(() => riskRegister(items, today), [items, today])
  const names = new Map(items.map((r) => [r.id, r.title]))
  const name = (id: string) => names.get(id) ?? id
  const base = filterRisks(rows, filters, layout)
  const facets = useView(
    base.visible,
    [
      { label: 'Severity', read: (r) => r.severity },
      { label: 'Owner', read: (r) => r.owner?.id ?? '', name },
      { label: 'Project', read: (r) => r.project?.id ?? '', name },
      { label: 'Type', read: (r) => (r.dependency ? 'Dependency' : 'Risk') },
      { label: 'Status', read: (r) => r.item.status },
      { label: 'Review date', read: (r) => r.item.target },
    ],
    { choices: rows, groupable: false, disabled: busy, sortable: false },
  )
  const result = {
    ...base,
    tabs: filterRisks(facets.match(rows), filters, layout).tabs,
    visible: facets.rows,
  }
  const visible = useMemo(() => sortRisks(result.visible, sort), [result, sort])
  const current = visible.find((row) => row.item.id === selected)
  function close() {
    select(undefined)
    trigger.current?.focus()
  }
  function inspect(id: string, button: HTMLButtonElement) {
    if (busy) return
    trigger.current = button
    select(id)
  }
  function update(next: typeof filters) {
    select(undefined)
    setFilters(next)
  }
  function show(next: RiskLayout) {
    select(undefined)
    setLayout(next)
  }
  async function change(item: RecordItem) {
    if (busy) return
    setBusy(true)
    fail('')
    try {
      await save(item)
      if (selected === item.id && (item.status === 'Completed' || item.status === 'Canceled')) close()
    } catch (e) {
      fail(e instanceof Error ? e.message : 'Unable to save this change.')
    } finally {
      setBusy(false)
    }
  }
  const view = { rows: visible, today, inspect, selected, open }
  const map = layout === 'Dependency map'
  return (
    <div
      className="pr-review rk-page"
      onKeyDown={(e) => {
        if (
          e.key === 'Escape' &&
          current &&
          !busy &&
          !e.defaultPrevented &&
          (e.target as HTMLElement).closest('.rk-content')
        ) {
          e.stopPropagation()
          close()
        }
      }}
    >
      <RiskTools {...{ rows, result, filters, update, layout, show, panelId }} />
      {rows.length > 0 && facets.tools}
      {error && <p role="alert">{error}</p>}
      {facets.wrap(
        <div
          ref={surface}
          id={panelId}
          role="tabpanel"
          aria-label={layout}
          className="rk-content"
          aria-busy={busy}
        >
          {!visible.length ? (
            <EmptyState>
              {map && <TwoToneIcon {...workspaceGlyphs.infrastructure} size="auto" />}
              <h2>
                {!result.total
                  ? map
                    ? 'No dependencies yet'
                    : 'No risks or dependencies yet'
                  : map
                    ? 'No matching dependencies'
                    : 'No matching risks or dependencies'}
              </h2>
              {result.total > 0 ? (
                <Button
                  variant="pill"
                  onClick={() => {
                    facets.reset()
                    update({ ...initial, scope: 'all' })
                  }}
                >
                  <X />
                  Clear filters
                </Button>
              ) : (
                <Button
                  variant="primary"
                  onClick={() => create('risk', { category: map ? 'Dependency' : 'Risk' })}
                >
                  <Plus />
                  {map ? 'New dependency' : 'New risk'}
                </Button>
              )}
            </EmptyState>
          ) : (
            <div className="rk-view">
              {layout === 'List' ? (
                <RiskList {...view} {...{ sort, order, change, busy }} />
              ) : layout === 'Board' ? (
                <RiskBoard {...view} {...{ change, busy }} />
              ) : (
                <DependencyMap {...view} items={items} />
              )}
            </div>
          )}
          <AnimatePresence initial={false}>
            {current && (
              <Fragment key="review">
                <RiskPanel
                  key={current.item.id}
                  row={current}
                  {...{ open, today, create, edit, close, busy, change }}
                />
              </Fragment>
            )}
          </AnimatePresence>
        </div>,
      )}
    </div>
  )
}
