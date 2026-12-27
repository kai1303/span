import { useLayoutEffect, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { ChevronLeft, Filter, ListTree, X } from 'lucide-react'
import { Button, MotionButton, Popover } from './primitives'
import { MenuList } from './primitives/Menus'
import { useControlMotion } from './motion'
import {
  breakdown,
  emptyGroup,
  valueName,
  type Condition,
  type Dimension,
  type FilterGroup,
} from './viewModel'
import './views.css'

type Source<T> = { fields: Dimension<T>[]; rows: T[]; disabled?: boolean }
type Builder<T> = Source<T> & {
  condition?: Condition
  add: (rule: Condition | FilterGroup) => void
  allowGroup?: boolean
}
function Picker<T>({ fields, rows, condition, add, allowGroup, close }: Builder<T> & { close: () => void }) {
  const [key, choose] = useState(condition?.field)
  const holder = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    holder.current?.querySelector('input')?.focus({ preventScroll: true })
  }, [key])
  const field = fields.find((f) => f.label === key)
  const { reveal } = useControlMotion()
  if (!field)
    return (
      <div ref={holder}>
        <MenuList
          label="Filter by"
          mode="single"
          placeholder="Add filter…"
          selected={[]}
          options={[
            ...(allowGroup ? [{ label: 'Filter group', value: '__group', icon: <ListTree /> }] : []),
            ...fields.map((f) => ({ label: f.label, value: f.label })),
          ]}
          choose={(value) => {
            if (value === '__group') {
              add(emptyGroup(crypto.randomUUID()))
              close()
            } else choose(value)
          }}
        />
      </div>
    )
  return (
    <motion.div ref={holder} {...reveal}>
      <Values {...{ condition, add, field, rows, close }} back={() => choose(undefined)} />
    </motion.div>
  )
}
function Values<T>({
  condition,
  add,
  field,
  rows,
  close,
  back,
}: Pick<Builder<T>, 'condition' | 'add' | 'rows'> & {
  field: Dimension<T>
  close: () => void
  back: () => void
}) {
  const [values, update] = useState(condition?.field === field.label ? condition.values : [])
  const [exclude, invert] = useState(condition?.exclude ?? false)
  const options = breakdown(rows, field).map(({ value, label, count }) => ({
    label,
    value,
    count,
  }))
  for (const value of values)
    if (!options.some((o) => o.value === value))
      options.push({ value, label: valueName(field, value), count: 0 })
  return (
    <>
      <div className="line vx-picker-head">
        <Button variant="quiet" aria-label="Back to properties" onClick={back}>
          <ChevronLeft />
        </Button>
        {field.label}
        <Button className="end" variant="pill" onClick={() => invert(!exclude)}>
          {exclude ? 'is not' : 'is'}
        </Button>
      </div>
      <MenuList
        mode="multiple"
        label={field.label}
        placeholder="Filter…"
        options={options}
        selected={values}
        choose={(v) => update(values.includes(v) ? values.filter((x) => x !== v) : [...values, v])}
      />
      <div className="line vx-picker-foot">
        <small>{values.length} selected</small>
        <Button
          className="end"
          variant="primary"
          disabled={!values.length}
          onClick={() => {
            add({ id: condition?.id ?? crypto.randomUUID(), field: field.label, values, exclude })
            close()
          }}
        >
          Apply
        </Button>
      </div>
    </>
  )
}
export function FilterBuilder<T>(props: Builder<T>) {
  const rule = props.condition
  const field = props.fields.find((f) => f.label === rule?.field)
  const names = field && rule ? rule.values.map((v) => valueName(field, v)).join(', ') : ''
  return (
    <Popover
      label={rule ? 'Edit ' + rule.field + ' filter' : 'Add filter'}
      valueLabel={names}
      disabled={props.disabled}
      className={rule ? 'line vx-edit' : 'pill vx-tool'}
      surface="ds-single vx-picker"
      trigger={
        rule ? (
          <>
            {rule.field}
            <small>{rule.exclude ? 'is not' : 'is'}</small>
            <span className="clip">{names}</span>
          </>
        ) : (
          <>
            <Filter /> Filter
          </>
        )
      }
    >
      {(close) => <Picker {...props} close={close} />}
    </Popover>
  )
}
type Chips<T> = Source<T> & {
  group: FilterGroup
  change: (g: FilterGroup) => void
  depth?: number
  remove?: () => void
}
export function FilterChips<T>({ group, change, depth = 0, remove, ...source }: Chips<T>) {
  const { reduced, transition, interactive } = useControlMotion()
  const children = group.children
  const del = (id: string) => change({ ...group, children: children.filter((c) => c.id !== id) })
  return (
    <div
      className="line vx-chips"
      data-nested={depth > 0}
      role="group"
      aria-label={depth ? 'Filter group' : 'Filters'}
    >
      {children.length > 1 && (
        <Button
          variant="quiet"
          disabled={source.disabled}
          aria-label={'Match ' + group.mode + ', toggle operator'}
          onClick={() => change({ ...group, mode: group.mode === 'and' ? 'or' : 'and' })}
        >
          {group.mode.toUpperCase()}
        </Button>
      )}
      <AnimatePresence initial={false}>
        {children.map((node) => (
          <motion.div
            key={node.id}
            className="line vx-chip"
            layout={reduced ? false : 'position'}
            initial={reduced ? false : { opacity: 0, scale: 0.94 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0 }}
            transition={transition}
          >
            {'children' in node ? (
              <FilterChips
                {...source}
                depth={depth + 1}
                group={node}
                remove={() => del(node.id)}
                change={(g) =>
                  change({ ...group, children: children.map((c) => (c.id === node.id ? g : c)) })
                }
              />
            ) : (
              <>
                <FilterBuilder
                  {...source}
                  condition={node}
                  add={(rule) =>
                    change({ ...group, children: children.map((c) => (c.id === node.id ? rule : c)) })
                  }
                />
                <MotionButton
                  {...interactive}
                  aria-label={'Remove ' + node.field + ' filter'}
                  disabled={source.disabled}
                  onClick={() => del(node.id)}
                >
                  <X />
                </MotionButton>
              </>
            )}
          </motion.div>
        ))}
      </AnimatePresence>
      <FilterBuilder
        {...source}
        allowGroup={depth < 3}
        add={(rule) => change({ ...group, children: [...children, rule] })}
      />
      {remove ? (
        <Button aria-label="Remove filter group" variant="quiet" disabled={source.disabled} onClick={remove}>
          <X />
        </Button>
      ) : (
        !!children.length && (
          <Button variant="quiet" disabled={source.disabled} onClick={() => change(emptyGroup())}>
            Clear
          </Button>
        )
      )}
    </div>
  )
}
