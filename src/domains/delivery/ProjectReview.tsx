import { useReadingView } from '../../readingView'
import { useId, useMemo, useRef, useState } from 'react'
import { AnimatePresence, MotionConfig } from 'motion/react'
import { PanelRight, X } from 'lucide-react'
import { Button, MotionButton, Panel, EmptyState } from '../../design-system/primitives'
import { DetailsPane, useControlMotion, useViewMotion } from '../../design-system'
import { initialFilters, ProjectFilters } from './ProjectFilters'
import { layouts, Records } from '../../Controls'
import type { RecordItem } from '../../workspace'
import { useView } from '../../design-system/Views'
import { reviewDimensions } from './reviewDimensions'
import { ProjectRows } from './ProjectRows'
import { ReviewDetails } from './ReviewDetails'
import { rankedReviews, filterReviews } from './reviewFilters'
import './project-review.css'

type Props = {
  rows: RecordItem[]
  items: RecordItem[]
  today: string
  save: (item: RecordItem) => Promise<void>
} & (
  | { preview: true; open?: never }
  | {
      preview?: false
      open: (item: RecordItem) => void
      change: (item: RecordItem) => Promise<void>
      saving: boolean
      error: string
    }
)

export function ProjectReview(props: Props) {
  const { rows, items, today, open, save, preview } = props
  const { interactive } = useControlMotion()
  const [filters, setFilters] = useState(initialFilters)
  const [layout, setLayout] = useState<(typeof layouts)[number]>('List')
  const surface = useViewMotion(layout + filters.filter)
  const [selected, select] = useState(preview ? rows[0]?.id : undefined)
  const [editing, edit] = useState(false)
  const [moveFocus, focus] = useState(false)
  const toggle = useRef<HTMLButtonElement>(null)
  const last = useRef<HTMLButtonElement | null>(null)
  const group = useId()
  const panelId = useId()
  const reviews = useMemo(() => rankedReviews(rows, items, today), [rows, items, today])
  const { visible: matched } = useMemo(
    () => filterReviews(reviews, items, filters.query, filters.status, filters.health, filters.filter),
    [reviews, items, filters],
  )
  const view = useView(matched, reviewDimensions(reviews, today), {
    choices: reviews,
    disabled: editing,
    groupable: layout === 'List',
  })
  const { tabs, levels } = filterReviews(
    view.match(reviews),
    items,
    filters.query,
    filters.status,
    filters.health,
    filters.filter,
  )
  const visible = view.rows
  const current = layout === 'List' && visible.find((row) => row.project.id === selected)
  useReadingView(
    preview
      ? undefined
      : {
          page: 'projects',
          layout,
          rows: visible.map((row) => row.project),
          focus: current ? current.project : undefined,
          filters: [
            filters.query && 'Search: ' + filters.query,
            filters.status && 'Status: ' + filters.status,
            filters.health && 'Health: ' + filters.health,
            filters.filter !== 'all' ? (tabs.find((t) => t.key === filters.filter)?.label ?? '') : '',
            ...view.viewFilters,
          ].filter(Boolean),
        },
  )
  function show(next: typeof layout) {
    focus(false)
    setLayout(next)
  }
  function changeFilters(next: typeof filters) {
    focus(false)
    setFilters(next)
  }
  function clear() {
    select(undefined)
    view.reset()
    changeFilters(initialFilters)
  }
  function close() {
    if (editing) return
    select(undefined)
    const trigger = last.current?.isConnected ? last.current : toggle.current
    trigger?.focus()
  }
  function inspect(id: string) {
    select(id)
    focus(true)
  }
  function follow(record: RecordItem) {
    if (!visible.some((row) => row.project.id === record.id)) {
      if (open) return open(record)
      clear()
    }
    inspect(record.id)
  }
  return (
    <MotionConfig reducedMotion="user">
      <div
        className="cr-collection pr-review"
        onKeyDown={(e) => {
          if (e.key === 'Escape' && current && !editing && !(e.target instanceof HTMLInputElement)) {
            e.stopPropagation()
            close()
          }
        }}
      >
        <ProjectFilters
          tools={view.tools}
          {...{ filters, tabs, levels, panelId, layout, show, preview, editing }}
          count={visible.length}
          total={rows.length}
          onChange={changeFilters}
        >
          {layout === 'List' && (
            <MotionButton
              variant="quiet"
              className="end"
              ref={toggle}
              {...interactive}
              aria-expanded={!!current}
              aria-label={current ? 'Hide details' : 'Show details'}
              disabled={editing || (!current && !visible.length)}
              onClick={() => {
                last.current = null
                if (current) close()
                else inspect(visible[0].project.id)
              }}
            >
              <PanelRight />
            </MotionButton>
          )}
        </ProjectFilters>
        {!preview && props.error && <p role="alert">{props.error}</p>}
        {view.wrap(
          <div
            ref={surface}
            id={panelId}
            role={preview ? undefined : 'tabpanel'}
            aria-label={preview ? undefined : layout}
          >
            {!visible.length ? (
              <EmptyState>
                <h2>No matching projects</h2>
                <Button variant="pill" onClick={clear}>
                  <X /> Clear filters
                </Button>
              </EmptyState>
            ) : !preview && layout !== 'List' ? (
              <div className="cr-scroll" aria-busy={props.saving}>
                <Records
                  layout={layout}
                  items={visible.map((row) => row.project)}
                  change={props.change}
                  onOpen={props.open}
                />
              </div>
            ) : (
              <Panel className="pane pr-body">
                <div className="vx-project-groups">
                  {view.grouped((groupRows) => (
                    <ProjectRows
                      visible={groupRows}
                      change={preview ? undefined : props.change}
                      saving={!preview && props.saving}
                      {...{ open, selected, editing, group, today }}
                      review={(id, trigger) => {
                        last.current = trigger
                        if (open && selected === id) close()
                        else inspect(id)
                      }}
                    />
                  ))}
                </div>
                <AnimatePresence mode="wait">
                  {current && (
                    <DetailsPane
                      key={current.project.id}
                      title={current.project.title}
                      onClose={close}
                      moveFocus={moveFocus}
                      locked={editing}
                    >
                      <ReviewDetails
                        {...{ current, today, editing, edit, open, follow, save }}
                        change={preview ? undefined : props.change}
                        busy={!preview && props.saving}
                      />
                    </DetailsPane>
                  )}
                </AnimatePresence>
              </Panel>
            )}
          </div>,
        )}
      </div>
    </MotionConfig>
  )
}
