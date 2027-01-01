import { TwoToneIcon } from '../TwoToneIcon'
import { workspaceGlyphs } from '../workspaceGlyphs'
import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { motion } from 'motion/react'
import { Check, ChevronDown } from 'lucide-react'
import { useControlMotion } from '../motion'
import { Popover, Layer } from './Popover'
import { CheckMark } from './controlIcons'
import './menus.css'

export type MenuOption<T extends string = string> = {
  value: T
  label: string
  icon?: ReactNode
  shortcut?: string
  count?: number
  submenu?: { label: string; options: readonly MenuOption<T>[]; value: T }
  divider?: boolean
  unread?: boolean
  disabled?: boolean
}
type MenuProps<T extends string> = {
  label: string
  options: readonly MenuOption<T>[]
  disabled?: boolean
  placeholder?: string
  searchable?: boolean
  allowCreate?: boolean
}
type ListProps<T extends string> = MenuProps<T> & {
  mode: 'menu' | 'single' | 'multiple'
  selected: readonly T[]
  choose: (value: T) => void
}
export function MenuList<T extends string>({
  label,
  options,
  mode,
  selected,
  choose,
  allowCreate,
  placeholder,
  searchable,
}: ListProps<T>) {
  const id = useId()
  const list = useRef<HTMLDivElement>(null)
  const branchAnchor = useRef<HTMLElement>(null)
  const [expanded, expand] = useState<T>()
  const timer = useRef<number>(undefined)
  useEffect(() => () => window.clearTimeout(timer.current), [])
  const collapse = useCallback((restore = true) => {
    window.clearTimeout(timer.current)
    expand(undefined)
    if (restore) list.current?.focus({ preventScroll: true })
  }, [])
  // A menu can opt into filtering without turning its actions into selectable options.
  const search = mode !== 'menu' || searchable
  const multi = mode === 'multiple'
  const [query, filter] = useState('')
  const [active, highlight] = useState<T | undefined>(mode === 'single' ? selected[0] : undefined)
  const entered = query.trim()
  const normalized = entered.toLowerCase()
  const duplicate =
    allowCreate && mode === 'single' && !!entered && selected.some((v) => v.toLowerCase() === normalized)
  const rows = duplicate ? [] : options.filter((row) => row.label.toLowerCase().includes(normalized))
  if (
    allowCreate &&
    !duplicate &&
    entered &&
    entered.length <= 100 &&
    !rows.some((o) => o.label.toLowerCase() === normalized)
  ) {
    const create = { value: entered as T, label: 'Create “' + entered + '”' }
    if (mode === 'single') rows.unshift(create)
    else rows.push(create)
  }
  const enabled = rows.filter((row) => !row.disabled)
  const current = enabled.find((row) => row.value === active) ?? enabled[0]
  const { transition } = useControlMotion()
  const rowId = (index: number) => id + '-' + index
  const descendant = current ? rowId(rows.indexOf(current)) : undefined
  const branch = enabled.find((row) => row.value === expanded)?.submenu
  function activate(row: MenuOption<T>) {
    window.clearTimeout(timer.current)
    if (!row.submenu) {
      choose(row.value)
      if (allowCreate) filter('')
      return
    }
    branchAnchor.current = document.getElementById(rowId(rows.indexOf(row)))
    highlight(row.value)
    expand(row.value)
  }
  function hover(row: MenuOption<T>) {
    window.clearTimeout(timer.current)
    if (expanded && row.value !== expanded) collapse()
    if (row.disabled) return
    highlight(row.value)
    if (row.submenu && expanded !== row.value) timer.current = window.setTimeout(() => activate(row), 170)
  }
  function navigate(e: KeyboardEvent) {
    if (e.nativeEvent.isComposing || e.altKey || e.metaKey || e.ctrlKey) return
    const i = enabled.indexOf(current)
    const n = enabled.length
    window.clearTimeout(timer.current)
    const shortcut =
      !query &&
      enabled.find((row) => row.shortcut?.toLowerCase() === (e.key === ' ' ? 'space' : e.key.toLowerCase()))
    if (e.key === 'ArrowRight' && current?.submenu) {
      e.preventDefault()
      activate(current)
      return
    }
    if (shortcut || e.key === 'Enter' || (e.key === ' ' && !query)) {
      e.preventDefault()
      if (current) activate(shortcut || current)
      return
    }
    if (!current) return
    let next
    if (e.key === 'ArrowDown') next = enabled[(i + 1) % n]
    if (e.key === 'ArrowUp') next = enabled[(i + n - 1) % n]
    if (!query && e.key === 'Home') next = enabled[0]
    if (!query && e.key === 'End') next = enabled[n - 1]
    if (!search && e.key.length === 1)
      next = enabled.find((row) => row.label.toLowerCase().startsWith(e.key.toLowerCase()))
    if (!next) return
    e.preventDefault()
    highlight(next.value)
    document.getElementById(rowId(rows.indexOf(next)))?.scrollIntoView({ block: 'nearest' })
  }
  return (
    <div onKeyDown={navigate}>
      {search && (
        <input
          data-initial
          className="ds-menu-search"
          maxLength={allowCreate ? 100 : undefined}
          size={1}
          autoComplete="off"
          role={mode === 'menu' ? 'searchbox' : 'combobox'}
          aria-label={(mode === 'menu' ? 'Search ' : 'Change ') + label.toLowerCase()}
          aria-autocomplete={mode === 'menu' ? undefined : 'list'}
          aria-expanded={mode === 'menu' ? undefined : true}
          aria-controls={id}
          aria-activedescendant={descendant}
          placeholder={placeholder ?? 'Change ' + label.toLowerCase() + '…'}
          value={query}
          onChange={(e) => {
            filter(e.target.value)
            highlight(undefined)
            list.current?.scrollTo(0, 0)
          }}
        />
      )}
      <div
        ref={list}
        id={id}
        className="ds-menu-list"
        role={mode === 'menu' ? 'menu' : 'listbox'}
        aria-label={label}
        aria-multiselectable={multi || undefined}
        tabIndex={search ? undefined : 0}
        data-initial={!search || undefined}
        aria-activedescendant={search ? undefined : descendant}
      >
        {rows.map((row, i) => {
          const checked = selected.includes(row.value)
          return (
            <motion.div
              key={row.value}
              id={rowId(i)}
              className="ds-menu-row"
              tabIndex={-1}
              data-divider={(row.divider && !!i) || undefined}
              data-unread={row.unread || undefined}
              data-active={row === current || undefined}
              role={mode === 'menu' ? 'menuitem' : 'option'}
              aria-label={row.unread ? 'Unread, ' + row.label : row.label}
              aria-selected={mode === 'menu' ? undefined : checked}
              aria-disabled={row.disabled}
              aria-haspopup={row.submenu ? 'dialog' : undefined}
              aria-expanded={row.submenu ? expanded === row.value : undefined}
              onPointerEnter={(e) => {
                // A keyboard-opened menu can appear under a stationary pointer.
                // Plain actions update on movement below. Branches also need their hover timer.
                if (e.pointerType === 'mouse' && (mode !== 'menu' || row.submenu || expanded)) hover(row)
              }}
              onPointerLeave={() => window.clearTimeout(timer.current)}
              onPointerMove={() => {
                if (!row.disabled) highlight(row.value)
              }}
              onMouseDown={(e) => e.preventDefault()}
              whileTap={row.disabled ? undefined : { opacity: 0.72 }}
              transition={transition}
              onClick={() => {
                if (!row.disabled) activate(row)
              }}
            >
              {multi && (
                <span className="ds-mark" aria-hidden>
                  {checked && <CheckMark />}
                </span>
              )}
              {row.icon}
              <span className="clip">{row.label}</span>
              {mode === 'single' && checked && <Check className="ds-selected" aria-hidden />}
              {row.count != null && <small className="end">{row.count}</small>}
              {row.shortcut && (
                <span className="ds-key" aria-hidden>
                  {row.shortcut}
                </span>
              )}
              {row.submenu && (
                <svg className="ds-branch" viewBox="0 0 16 16" fill="currentColor" aria-hidden>
                  <path d="M6.75194 10.6239C6.41861 10.8183 6 10.5779 6 10.192V5.80802C6 5.42212 6.41861 5.18169 6.75194 5.37613L10.5096 7.56811C10.8404 7.76105 10.8404 8.23895 10.5096 8.43189L6.75194 10.6239Z" />
                </svg>
              )}
            </motion.div>
          )
        })}
      </div>
      {branch && (
        <Layer
          anchor={branchAnchor}
          id={id + '-submenu'}
          placement="submenu"
          className="ds-context"
          label={branch.label}
          close={collapse}
          dialog
        >
          <div
            onKeyDown={(e) => {
              if (e.key === 'ArrowLeft' && !e.defaultPrevented && !(e.target as HTMLInputElement).value) {
                e.preventDefault()
                collapse()
              }
            }}
          >
            <MenuList
              mode="single"
              label={branch.label}
              options={branch.options}
              selected={[branch.value]}
              choose={choose}
            />
          </div>
        </Layer>
      )}
      {(!rows.length || duplicate) && (
        <div className="ds-menu-empty" role="status">
          {duplicate ? 'Already added' : search ? 'No matching options' : 'No matching actions'}
        </div>
      )}
    </div>
  )
}

export function Dropdown<T extends string>({
  trigger,
  className,
  align,
  onSelect,
  ...props
}: MenuProps<T> & {
  trigger: ReactNode
  className?: string
  align?: 'start' | 'end'
  onSelect: (value: T) => void
}) {
  return (
    <Popover
      kind="menu"
      align={align}
      label={props.label}
      disabled={props.disabled}
      className={className}
      trigger={trigger}
      surface="ds-menu"
    >
      {(close) => (
        <MenuList
          {...props}
          mode="menu"
          selected={[]}
          choose={(value) => {
            close()
            onSelect(value)
          }}
        />
      )}
    </Popover>
  )
}

export type SingleSelectProps<T extends string> = MenuProps<T> & {
  value: T
  triggerLabel?: string
  triggerIcon?: ReactNode
  className?: string
  title?: string
  name?: string
  required?: boolean
  onChange: (value: T) => void
}
export function SingleSelect<T extends string>({
  value,
  onChange,
  triggerLabel,
  triggerIcon,
  className,
  title,
  name,
  required,
  ...props
}: SingleSelectProps<T>) {
  const selected = props.options.find((row) => row.value === value)
  const [missing, report] = useState(false)
  const invalid = required && missing && !value && !props.disabled
  return (
    <>
      {/* Keep validation and FormData on the form while the visible control uses the shared menu. */}
      {(required || name) && (
        <input
          type={required ? 'text' : 'hidden'}
          hidden
          tabIndex={-1}
          autoComplete="off"
          disabled={props.disabled}
          name={name}
          required={required}
          value={value}
          onChange={() => {}}
          onInvalid={(event) => {
            event.preventDefault()
            report(true)
            const trigger = event.currentTarget.nextElementSibling
            if (trigger instanceof HTMLButtonElement) trigger.focus()
          }}
        />
      )}
      <Popover
        kind="listbox"
        className={className ? 'ds-trigger ' + className : 'ds-trigger'}
        title={title}
        invalid={invalid}
        label={props.label}
        disabled={props.disabled}
        valueLabel={selected?.label}
        trigger={
          <>
            {triggerIcon ?? selected?.icon}
            <span className="clip">{triggerLabel ?? selected?.label ?? props.label}</span>
            {!selected?.icon && <ChevronDown className="end" aria-hidden />}
          </>
        }
        surface="ds-single"
      >
        {(close) => (
          <MenuList
            {...props}
            mode="single"
            selected={[value]}
            choose={(v) => {
              close()
              report(false)
              if (v !== value) onChange(v)
            }}
          />
        )}
      </Popover>
      {invalid && <span role="alert">Choose a value for {props.label.toLowerCase()}.</span>}
    </>
  )
}

export function MultiSelect<T extends string>({
  icon,
  value,
  onChange,
  ...props
}: MenuProps<T> & {
  icon?: ReactNode
  value: readonly T[]
  onChange: (value: T[]) => void
}) {
  const chosen = props.options.filter((row) => value.includes(row.value))
  const names = chosen.map((row) => row.label).join(', ')
  return (
    <Popover
      kind="listbox"
      label={props.label}
      disabled={props.disabled}
      valueLabel={names}
      trigger={
        <>
          {(chosen.length === 1 && chosen[0].icon) || icon || (
            <TwoToneIcon {...workspaceGlyphs.team} size={16} />
          )}
          <span className="clip">{names || props.label}</span>
        </>
      }
      surface="ds-multiple"
    >
      {() => (
        <MenuList
          {...props}
          mode="multiple"
          selected={value}
          choose={(v) => onChange(value.includes(v) ? value.filter((id) => id !== v) : [...value, v])}
        />
      )}
    </Popover>
  )
}
