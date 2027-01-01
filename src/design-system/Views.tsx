import { useState, useId, useLayoutEffect, useRef, type ReactNode } from 'react'
import { motion, AnimatePresence } from 'motion/react'
import { ChevronRight, ChartNoAxesColumn, Plus, SlidersHorizontal, X } from 'lucide-react'
import { Button, MotionButton, Popover, Select, Switcher, Tooltip } from './primitives'
import { useControlMotion } from './motion'
import { FilterChips } from './FilterBuilder'
import {
  valueName,
  breakdown,
  emptyGroup,
  filterView,
  groupedRows,
  type Dimension,
  type FilterGroup,
} from './viewModel'
import './views.css'

export function ViewTabs<T extends string>({
  tabs,
  value,
  onChange,
  label,
  panelId,
  icon,
  disabled,
  children,
}: {
  tabs: { key: T; label: string; count?: number }[]
  value: T
  onChange: (value: T) => void
  label: string
  panelId?: string
  icon?: (key: T) => ReactNode
  disabled?: boolean
  children?: ReactNode
}) {
  const byKey = new Map(tabs.map((tab) => [tab.key, tab]))
  const row = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const selected = row.current?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')
    const strip = selected?.parentElement
    if (!strip || !selected) return
    // Keep deep links and keyboard selection visible without scrolling the page.
    const reveal = () => {
      if (strip.scrollWidth <= strip.clientWidth) return
      const { left, right } = strip.getBoundingClientRect()
      const tab = selected.getBoundingClientRect()
      if (tab.left < left) strip.scrollLeft += tab.left - left - 2
      else if (tab.right > right) strip.scrollLeft += tab.right - right + 2
    }
    const observer = new ResizeObserver(reveal)
    observer.observe(strip)
    observer.observe(selected)
    reveal()
    return () => observer.disconnect()
  }, [value])
  return (
    <div ref={row} className="line vx-tabs">
      <Switcher
        fit
        label={label}
        panelId={panelId}
        icon={icon}
        options={tabs.map((tab) => tab.key)}
        optionLabel={(key) => byKey.get(key)!.label}
        count={(key) => byKey.get(key)?.count}
        value={value}
        disabled={disabled}
        onChange={onChange}
        onReselect={onChange}
      />
      {children}
    </div>
  )
}
export function GroupHeader({
  title,
  count,
  create,
  children,
}: {
  title: string
  count: number
  create?: () => void
  children: ReactNode
}) {
  const [open, toggle] = useState(true)
  const id = useId()
  const { interactive, transition, reduced } = useControlMotion()
  return (
    <div className="vx-group">
      <div className="line vx-heading">
        <MotionButton
          className="line"
          {...interactive}
          aria-expanded={open}
          aria-controls={id}
          onClick={() => toggle(!open)}
        >
          <motion.span animate={{ rotate: open ? 90 : 0 }} transition={transition}>
            <ChevronRight />
          </motion.span>
          <span className="clip">{title}</span>
          <small>{count}</small>
        </MotionButton>
        {create && (
          <MotionButton
            {...interactive}
            variant="quiet"
            className="end"
            aria-label={'Add to ' + title}
            onClick={create}
          >
            <Plus />
          </MotionButton>
        )}
      </div>
      <motion.div
        id={id}
        initial={false}
        animate={{ height: open ? 'auto' : 0, opacity: open ? 1 : 0 }}
        inert={!open}
        transition={transition}
        style={{ overflow: open && reduced ? 'visible' : 'clip' }}
      >
        {children}
      </motion.div>
    </div>
  )
}
type Display = { group: string; order: string; reverse: boolean }
export function DisplayOptions({
  fields,
  display,
  change,
  disabled,
  groupable = true,
}: {
  fields: string[]
  display: Display
  change: (value: Display) => void
  disabled?: boolean
  groupable?: boolean
}) {
  const options = fields.map((label) => ({ label, value: label }))
  return (
    <Popover
      trigger={
        <>
          <SlidersHorizontal />
          Display
        </>
      }
      className="pill vx-tool"
      label="Display options"
      align="end"
      disabled={disabled}
    >
      {() => (
        <>
          {groupable && (
            <div className="ds-panel-row">
              Grouping
              <Select<string>
                label="Grouping"
                value={display.group}
                onChange={(group) => change({ ...display, group })}
                options={[{ label: 'No grouping', value: '' }, ...options]}
              />
            </div>
          )}
          <div className="ds-panel-row">
            Ordering
            <Select<string>
              label="Ordering"
              value={display.order}
              onChange={(order) => change({ ...display, order, reverse: false })}
              options={[{ label: 'Default', value: '' }, ...options]}
            />
          </div>
          {display.order && (
            <div className="ds-panel-row">
              Direction
              <Switcher
                label="Sort direction"
                options={['Ascending', 'Descending']}
                value={display.reverse ? 'Descending' : 'Ascending'}
                onChange={(v) => change({ ...display, reverse: v === 'Descending' })}
              />
            </div>
          )}
        </>
      )}
    </Popover>
  )
}
export function BreakdownPanel<T>({
  rows,
  fields,
  selected,
  pick,
  close,
  disabled,
}: {
  rows: T[]
  fields: Dimension<T>[]
  selected?: { field: string; value: string }
  pick: (v?: { field: string; value: string }) => void
  close: () => void
  disabled?: boolean
}) {
  const [label, set] = useState(selected?.field ?? fields[0].label)
  const field = fields.find((f) => f.label === label) ?? fields[0]
  const { interactive, transition, reduced } = useControlMotion()
  return (
    <motion.aside
      aria-label="Breakdown"
      className="vx-side pane"
      initial={reduced ? false : { opacity: 0, x: 10 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: reduced ? 0 : 10 }}
      transition={transition}
    >
      <div className="line">
        <Select<string>
          label="Break down by"
          value={field.label}
          onChange={set}
          options={fields.map((f) => ({ label: f.label, value: f.label }))}
        />
        <Button variant="quiet" className="end" aria-label="Close breakdown" onClick={close}>
          <X />
        </Button>
      </div>
      {breakdown(rows, field).map(({ label, value, count }) => {
        const active = selected?.field === field.label && selected.value === value
        return (
          <MotionButton
            {...interactive}
            className="line vx-facet"
            key={value}
            disabled={disabled}
            aria-pressed={active}
            onClick={() => pick(active ? undefined : { field: field.label, value })}
          >
            <motion.span
              className="vx-fill"
              animate={{ width: (100 * count) / rows.length + '%' }}
              transition={transition}
            />
            <span className="clip">{label}</span>
            <small className="end">{count}</small>
          </MotionButton>
        )
      })}
      {!rows.length && <small>No matching records</small>}
    </motion.aside>
  )
}
export function useView<T>(
  source: T[],
  fields: Dimension<T>[],
  options: {
    disabled?: boolean
    groupable?: boolean
    sortable?: boolean
    initialGroup?: string
    expanded?: boolean
    choices?: T[]
    renderLimit?: number
  } = {},
) {
  const [group, change] = useState<FilterGroup>(() => emptyGroup())
  const [expanded, toggle] = useState(!!options.expanded)
  const [selected, pick] = useState<{ field: string; value: string }>()
  const [display, configure] = useState<Display>({
    group: options.initialGroup ?? '',
    order: '',
    reverse: false,
  })
  const { disabled, groupable } = options
  const activeField = fields.find((f) => f.label === selected?.field)
  const filtered = filterView(source, fields, group)
  const applySelection = (input: T[]) =>
    selected && activeField
      ? filterView(input, fields, {
          ...emptyGroup(),
          children: [{ field: activeField.label, id: 'facet', values: [selected.value], exclude: false }],
        })
      : input
  const rows = applySelection(filtered)
  const match = (input: T[]) => applySelection(filterView(input, fields, group))
  const order = fields.find((f) => f.label === display.order)
  const sorted = order
    ? [...rows].sort(
        (a, b) =>
          valueName(order, String(order.read(a))).localeCompare(
            valueName(order, String(order.read(b))),
            undefined,
            { numeric: true },
          ) * (display.reverse ? -1 : 1),
      )
    : rows
  const grouping = groupable === false ? undefined : fields.find((f) => f.label === display.group)
  const reset = () => {
    change(emptyGroup())
    pick(undefined)
  }
  const tools = (
    <div className="line vx-tools">
      <FilterChips fields={fields} rows={options.choices ?? source} {...{ group, change, disabled }} />
      {selected && activeField && (
        <Button className="line vx-selected" onClick={() => pick(undefined)} disabled={disabled}>
          <span className="clip">
            {selected.field} ·{' '}
            {selected.value ? activeField.name?.(selected.value) || selected.value : 'None'}
          </span>
          <X />
        </Button>
      )}
      <div className="line end">
        {options.sortable !== false && (
          <DisplayOptions
            fields={fields.filter((f) => !f.multiple).map((f) => f.label)}
            {...{ display, disabled, groupable }}
            change={configure}
          />
        )}
        <Tooltip
          variant="quiet"
          aria-label="Toggle breakdown"
          hint="Breakdown"
          aria-expanded={expanded}
          onClick={() => toggle(!expanded)}
        >
          <ChartNoAxesColumn />
        </Tooltip>
      </div>
    </div>
  )
  const wrap = (content: ReactNode) => (
    <div className="vx-wrap">
      <div>{content}</div>
      <AnimatePresence>
        {expanded && (
          <BreakdownPanel
            rows={filtered}
            {...{ fields, selected, pick, disabled }}
            close={() => toggle(false)}
          />
        )}
      </AnimatePresence>
    </div>
  )
  const visible = options.renderLimit === undefined ? sorted : sorted.slice(0, options.renderLimit)
  const grouped = (render: (items: T[]) => ReactNode, create?: (field: string, value: string) => void) =>
    grouping
      ? groupedRows(visible, grouping).map((g) => (
          <GroupHeader
            key={grouping.label + ':' + g.value}
            count={g.rows.length}
            title={g.title}
            create={create ? () => create(grouping.label, g.value) : undefined}
          >
            {render(g.rows)}
          </GroupHeader>
        ))
      : render(visible)
  const describeFilters = (node: FilterGroup): string =>
    node.children
      .flatMap((child) => {
        if ('children' in child) {
          const label = describeFilters(child)
          return label ? ['(' + label + ')'] : []
        }
        const field = fields.find((f) => f.label === child.field)
        if (!field || !child.values.length) return []
        return [
          field.label +
            (child.exclude ? ' excludes ' : ' is ') +
            child.values.map((v) => valueName(field, v)).join(', '),
        ]
      })
      .join(' ' + node.mode + ' ')
  const viewFilters = [
    describeFilters(group),
    selected && activeField ? selected.field + ' is ' + valueName(activeField, selected.value) : '',
    grouping && 'Grouped by ' + grouping.label,
    order && 'Sorted by ' + order.label + (display.reverse ? ' descending' : ' ascending'),
  ].filter((label): label is string => !!label)
  return {
    viewFilters,
    tools,
    wrap,
    grouped,
    rows: sorted,
    reset,
    display,
    match,
  }
}
