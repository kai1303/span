import { AnimatePresence } from 'motion/react'
import { Fragment, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Button, useViewMotion, EmptyState } from '../../../design-system'
import type { RecordItem } from '../../../workspace'
import type { SummaryProps } from '../../contracts'
import { useRecordChange } from '../../../collections/useRecordChange'
import { ObjectiveRows } from '../objectives/ObjectiveRows'
import { ObjectivePanel } from '../objectives/ObjectivePanel'
import { ResultDialog, type Action } from '../objectives/ResultDialog'
import { currency, initial, matches, portfolio, seats, totals, type Section } from './portfolio'
import { headings, sections, strategyPath } from '../sections'
import { Tools } from './Tools'
import { Indicators } from './Indicators'
import { Outcomes } from './Outcomes'
import { Financials } from './Financials'
import { RecordPanel } from './RecordPanel'
import { Records } from './Records'
import '../../stakeholders/decisions/decisions.css'
import '../../stakeholders/decisions/decision-panel.css'
import '../objectives/objectives.css'
import './dashboard.css'
import './responsive.css'
import './records.css'

type Props = SummaryProps & { save: (item: RecordItem) => Promise<void>; section?: Section }
export function Dashboard({ items, today, create, open, edit, go, save, section }: Props) {
  const [filters, apply] = useState(initial)
  const [currencyChoice, select] = useState('')
  const [selected, pick] = useState<string>()
  const [dialog, setDialog] = useState<{ item: RecordItem; action: Action }>()
  const trigger = useRef<HTMLButtonElement | null>(null)
  const board = useRef<HTMLDivElement>(null)
  const index = useMemo(() => portfolio(items, today), [items, today])
  const scope = section ? { ...index, rows: index.rows.filter((r) => r.kind === section) } : index
  const filtered = matches(scope, filters)
  const units = [...new Set(filtered.filter((r) => r.kind !== 'objective' && !seats(r)).map(currency))].sort()
  const unit = units.includes(currencyChoice) ? currencyChoice : (units[0] ?? 'USD')
  const rows = filtered.filter((r) => r.kind === 'objective' || seats(r) || currency(r) === unit)
  const overview = section ? undefined : totals(rows, unit)
  const active = section ?? sections.find((key) => rows.some((row) => row.kind === key)) ?? 'strategy'
  useLayoutEffect(() => {
    board.current?.closest('.scroll')?.scrollTo({ top: 0 })
  }, [section])
  const surface = useViewMotion(active + unit)
  const shown = section ? rows : rows.filter((r) => r.kind === active)
  const current = shown.find((r) => r.id === selected)
  const reset = () => {
    apply(initial)
    select('')
    pick(undefined)
  }
  const close = () => {
    pick(undefined)
    trigger.current?.focus({ preventScroll: true })
  }
  const act = (item: RecordItem, action: Action) => setDialog({ item, action })
  function inspect(item: RecordItem, source: HTMLButtonElement) {
    trigger.current = source
    pick(item.id)
  }
  function show(next: Section, id?: string) {
    const item = rows.find((row) => row.id === id)
    if (item) open(item)
    else go(strategyPath(next))
  }
  const { change, saving, error } = useRecordChange(save)
  const shared = { today, create, open, edit, inspect, act, selected, change, busy: saving }
  const filteredView = Object.values(filters).some(Boolean)
  return (
    <div
      ref={board}
      className="dc-page st-board"
      onKeyDown={(e) => {
        if (
          e.key === 'Escape' &&
          current &&
          !dialog &&
          !e.defaultPrevented &&
          (e.target as Element).closest('.dc-content')
        ) {
          e.stopPropagation()
          close()
        }
      }}
    >
      <Tools
        index={scope}
        {...{ filters, units, unit, reset }}
        count={rows.length}
        apply={(next) => {
          pick(undefined)
          apply(next)
        }}
        select={(next) => {
          pick(undefined)
          select(next)
        }}
      />
      {error && <p role="alert">{error}</p>}
      {!shown.length ? (
        <EmptyState>
          <h2>{section ? headings[active] : 'Strategy'}</h2>
          {filteredView && <p>No matching records</p>}
          {filteredView ? (
            <Button variant="pill" onClick={reset}>
              Clear filters
            </Button>
          ) : (
            <Button variant="primary" onClick={() => create(active)}>
              {active === 'strategy'
                ? 'New initiative'
                : active === 'objective'
                  ? 'New objective'
                  : 'New budget or headcount'}
            </Button>
          )}
        </EmptyState>
      ) : (
        <>
          {overview && (
            <>
              <Indicators
                data={overview}
                unit={unit}
                show={show}
                addSeats={() => create('budget', { category: 'Headcount' })}
              />
              <div className="st-grid">
                <Outcomes
                  data={overview}
                  {...{ unit, index, create, today }}
                  inspect={(id) => show('objective', id)}
                />
                <Financials inspect={(id) => show('budget', id)} data={overview} unit={unit} rows={rows} />
              </div>
            </>
          )}
          <div ref={surface} className="st-records dc-content" role="region" aria-label={headings[active]}>
            {active === 'objective' ? (
              <ObjectiveRows {...shared} close={close} rows={shown} index={index.objectives} />
            ) : (
              <Records key={active} {...shared} index={index} items={shown} />
            )}
            <AnimatePresence initial={false}>
              {current && (
                <Fragment key="review">
                  {current.kind === 'objective' ? (
                    <ObjectivePanel
                      {...shared}
                      key={current.id}
                      item={current}
                      detail={index.objectives.details.get(current.id)!}
                      close={close}
                    />
                  ) : (
                    <RecordPanel {...shared} key={current.id} item={current} index={index} close={close} />
                  )}
                </Fragment>
              )}
            </AnimatePresence>
          </div>
        </>
      )}
      {dialog && <ResultDialog {...dialog} save={save} close={() => setDialog(undefined)} />}
    </div>
  )
}
