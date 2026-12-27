import { AnimatePresence } from 'motion/react'
import { Fragment, useId, useMemo, useRef, useState } from 'react'
import { Plus, X } from 'lucide-react'
import { Button, Collapse, useView, useViewMotion, EmptyState } from '../../../design-system'
import { recordFields } from '../../../collections/dimensions'
import type { RecordItem } from '../../../workspace'
import type { SummaryProps } from '../../contracts'
import {
  decisionIndex,
  decisionMatches,
  decisionQueue,
  decisionLog,
  decisionTabs,
  initial,
  type Layout,
  type Scope,
} from './decisions'
import { DecisionTools } from './DecisionTools'
import { DecisionRows } from './DecisionRows'
import { DecisionPanel } from './DecisionPanel'
import { OutcomeDialog } from './OutcomeDialog'
import './decisions.css'

type Props = SummaryProps & { save: (item: RecordItem) => Promise<void> }

export function DecisionPage({ items, today, open, edit, create, save }: Props) {
  const panelId = useId()
  const [layout, show] = useState<Layout>('List')
  const [scope, choose] = useState<Scope>('all')
  const [filters, apply] = useState(initial)
  const [advanced, toggle] = useState(false)
  const surface = useViewMotion(layout + scope)
  const [selected, select] = useState<string>()
  const [outcome, record] = useState<RecordItem>()
  const [busy, setBusy] = useState(false)
  const [error, fail] = useState('')
  const trigger = useRef<HTMLButtonElement | null>(null)
  const log = layout === 'Decision log'
  const index = useMemo(() => decisionIndex(items, today), [items, today])
  const { source, matches } = decisionMatches(index, filters, log)
  const fields = recordFields('decision', items, today)
  const queue = log ? matches : decisionQueue(matches, today, scope)
  const view = useView(queue, fields, { choices: source, groupable: layout === 'List', sortable: !log })
  const narrowed = view.match(matches)
  const result = { tabs: decisionTabs(narrowed, today), visible: log ? decisionLog(view.rows) : view.rows }
  const current = result.visible.find((item) => item.id === selected)
  const filtered = Boolean(
    filters.query ||
    filters.owner ||
    filters.project ||
    (!log && (filters.status || scope !== 'all')) ||
    narrowed.length !== matches.length,
  )
  function reset() {
    choose('all')
    apply(initial)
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
    if (item.status === 'Completed') return record(item)
    setBusy(true)
    fail('')
    try {
      await save(item)
    } catch (e) {
      fail(e instanceof Error ? e.message : 'Could not update decision.')
    } finally {
      setBusy(false)
    }
  }
  const empty = !index.ordered.length
  const noLog = log && !source.length
  return (
    <div
      className="dc-page"
      onKeyDown={(e) => {
        if (
          e.key === 'Escape' &&
          current &&
          !outcome &&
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
        <DecisionTools
          {...{ index, panelId, layout, scope, filters, result, filtered, reset, advanced }}
          total={source.length}
          toggle={() => toggle(!advanced)}
          show={(next) => {
            select(undefined)
            show(next)
          }}
          choose={(next) => {
            select(undefined)
            choose(next)
          }}
          apply={(next) => {
            select(undefined)
            apply(next)
          }}
        />
      )}
      <Collapse open={advanced}>{view.tools}</Collapse>
      {error && <p role="alert">{error}</p>}
      {view.wrap(
        <div
          ref={surface}
          className="dc-content"
          id={panelId}
          role="tabpanel"
          aria-label={layout}
          aria-busy={busy}
        >
          {!result.visible.length ? (
            <EmptyState>
              <h2>
                {empty
                  ? 'Add your first decision'
                  : noLog
                    ? 'No completed decisions yet'
                    : 'No matching decisions'}
              </h2>
              {empty ? (
                <Button variant="primary" onClick={() => create('decision')}>
                  <Plus />
                  New decision
                </Button>
              ) : noLog ? (
                <Button variant="pill" onClick={() => show('List')}>
                  View decisions
                </Button>
              ) : (
                <Button variant="pill" onClick={reset}>
                  <X />
                  Clear filters
                </Button>
              )}
            </EmptyState>
          ) : (
            <DecisionRows
              {...{ today, create, layout, index, open, inspect, change, busy, selected }}
              rows={result.visible}
              grouping={fields.find((field) => field.label === view.display.group)}
            />
          )}
          <AnimatePresence initial={false}>
            {current && (
              <Fragment key="review">
                <DecisionPanel
                  key={current.id}
                  item={current}
                  detail={index.details.get(current.id)!}
                  {...{ items, open, edit, today, create, close, busy, change }}
                />
              </Fragment>
            )}
          </AnimatePresence>
        </div>,
      )}
      {outcome && <OutcomeDialog item={outcome} save={save} close={() => record(undefined)} />}
    </div>
  )
}
