import { AnimatePresence } from 'motion/react'
import { Fragment, useId, useMemo, useRef, useState } from 'react'
import { Plus, X } from 'lucide-react'
import { Button, Collapse, useView, useViewMotion, EmptyState } from '../../../design-system'
import { groupPreset, recordFields } from '../../../collections/dimensions'
import type { RecordItem } from '../../../workspace'
import type { SummaryProps } from '../../contracts'
import {
  commitmentIndex,
  confidence,
  initial,
  matches,
  queues,
  tabsFor,
  type Scope,
  type Layout,
} from './commitments'
import { CommitmentTools } from './CommitmentTools'
import { CommitmentRows } from './CommitmentRows'
import { CommitmentPanel } from './CommitmentPanel'
import { DeadlineCalendar } from './DeadlineCalendar'
import { ScheduleDialog } from './ScheduleDialog'
import '../decisions/decisions.css'
import '../decisions/decision-rows.css'
import '../decisions/decision-panel.css'
import './commitments.css'

type Props = SummaryProps & { save: (item: RecordItem) => Promise<void> }
export function CommitmentPage({ items, today, open, edit, create, save }: Props) {
  const panelId = useId()
  const [layout, show] = useState<Layout>('List')
  const [filters, apply] = useState(initial)
  const [scope, choose] = useState<Scope>('all')
  const [advanced, toggle] = useState(false)
  const surface = useViewMotion(layout + scope)
  const [selected, select] = useState<string>()
  const [schedule, reschedule] = useState<RecordItem>()
  const [busy, setBusy] = useState(false)
  const [error, fail] = useState('')
  const trigger = useRef<HTMLButtonElement | null>(null)
  const index = useMemo(() => commitmentIndex(items, today), [items, today])
  const filtered = matches(index, filters)
  const fields = recordFields('commitment', items, today)
  fields.push({ label: 'Confidence', read: confidence })
  const view = useView(queues(filtered, today)[scope], fields, {
    choices: index.rows,
    groupable: layout === 'List',
  })
  const narrowed = view.match(filtered)
  const current = view.rows.find((r) => r.id === selected)
  const hasFilters =
    scope !== 'all' || Object.values(filters).some(Boolean) || narrowed.length !== filtered.length
  const empty = !index.rows.length
  function reset() {
    apply(initial)
    choose('all')
    view.reset()
    select(undefined)
  }
  function close() {
    select(undefined)
    trigger.current?.focus()
  }
  function inspect(item: RecordItem, button: HTMLButtonElement) {
    if (busy) return
    trigger.current = button
    select(item.id)
    fail('')
  }
  async function change(item: RecordItem) {
    if (busy) return
    setBusy(true)
    fail('')
    try {
      await save(item)
    } catch (e) {
      fail(e instanceof Error ? e.message : 'Could not update commitment.')
    } finally {
      setBusy(false)
    }
  }
  const shared = { today, index, open, inspect, change, busy, selected }
  function content() {
    if (!view.rows.length)
      return (
        <EmptyState>
          <h2>{empty ? 'Add your first commitment' : 'No matching commitments'}</h2>
          {empty ? (
            <Button variant="primary" onClick={() => create('commitment')}>
              <Plus />
              New commitment
            </Button>
          ) : (
            <Button variant="pill" onClick={reset}>
              <X />
              Clear filters
            </Button>
          )}
        </EmptyState>
      )
    if (layout === 'Calendar')
      return <DeadlineCalendar {...shared} rows={view.rows} onNavigate={() => select(undefined)} />
    if (layout === 'Board') return <CommitmentRows {...shared} rows={view.rows} board />
    return (
      <div>
        {view.grouped(
          (rows) => (
            <CommitmentRows {...shared} rows={rows} />
          ),
          view.display.group === 'Title'
            ? undefined
            : (field, value) =>
                create(
                  'commitment',
                  field === 'Confidence'
                    ? { health: value === 'Unassessed' ? undefined : value }
                    : groupPreset(field, value, today),
                ),
        )}
      </div>
    )
  }
  return (
    <div
      className="dc-page cm-page"
      onKeyDown={(e) => {
        if (
          e.key === 'Escape' &&
          current &&
          !schedule &&
          !busy &&
          !e.defaultPrevented &&
          (e.target as Element).closest('.dc-content')
        ) {
          e.stopPropagation()
          close()
        }
      }}
    >
      {!empty && (
        <CommitmentTools
          {...{ index, layout, filters, scope, panelId, advanced }}
          count={view.rows.length}
          tabs={tabsFor(narrowed, today)}
          toggle={() => toggle(!advanced)}
          show={(next) => {
            select(undefined)
            show(next)
          }}
          choose={(next) => {
            select(undefined)
            choose(next)
          }}
          apply={(patch) => {
            select(undefined)
            apply({ ...filters, ...patch })
          }}
          reset={hasFilters ? reset : undefined}
        />
      )}
      <Collapse open={advanced}>{view.tools}</Collapse>
      {error && <p role="alert">{error}</p>}
      {view.wrap(
        <div
          ref={surface}
          className="dc-content"
          role="tabpanel"
          aria-label={layout}
          id={panelId}
          aria-busy={busy}
        >
          {content()}
          <AnimatePresence initial={false}>
            {current && (
              <Fragment key="review">
                <CommitmentPanel
                  key={current.id}
                  item={current}
                  detail={index.details.get(current.id)!}
                  {...{ items, today, create, open, edit, busy, change, close }}
                  reschedule={() => reschedule(current)}
                />
              </Fragment>
            )}
          </AnimatePresence>
        </div>,
      )}
      {schedule && <ScheduleDialog item={schedule} save={save} close={() => reschedule(undefined)} />}
    </div>
  )
}
