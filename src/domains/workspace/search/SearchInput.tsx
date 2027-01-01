import { useId, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { SearchField } from '../../../design-system/primitives'
import { TwoToneIcon } from '../../../design-system/TwoToneIcon'
import { workspaceGlyphs } from '../../../design-system/workspaceGlyphs'
import { MentionPicker } from '../../../design-system/primitives/WritingMenus'
import type { Choice, Filters } from './query'
import { complete, suggestions } from './suggestions'

const icons = {
  person: workspaceGlyphs.person,
  project: workspaceGlyphs.projects,
  status: workspaceGlyphs.status,
  label: workspaceGlyphs.tag,
  type: workspaceGlyphs.layers,
  is: workspaceGlyphs.filter,
  priority: workspaceGlyphs.flag,
  assignee: workspaceGlyphs.delegation,
  updated: workspaceGlyphs.calendar,
  before: workspaceGlyphs.calendar,
  after: workspaceGlyphs.calendar,
  domain: workspaceGlyphs.knowledge,
}

type Props = {
  input: RefObject<HTMLInputElement | null>
  today: string
  value: string
  change: (text: string) => void
  choices: Choice[]
  nodeTypes?: string[]
  filters: Filters
  invalid: boolean
  apply: (choice: Choice) => void
  move: (direction: number) => void
  submit: () => void
}

export function SearchInput({
  input,
  today,
  value,
  change,
  choices,
  nodeTypes,
  filters,
  invalid,
  apply,
  move,
  submit,
}: Props) {
  const id = useId()
  const [active, highlight] = useState<number>()
  const [cursor, show] = useState<{ text: string; caret: number }>()
  const restore = useRef<number | null>(null)
  const menu = useMemo(
    () =>
      cursor?.text === value
        ? suggestions(value, cursor.caret, { choices, filters, nodeTypes, today })
        : undefined,
    [cursor, value, choices, filters, nodeTypes, today],
  )
  const options = menu?.options ?? []
  const index = Math.min(active ?? (menu?.mode === 'prefix' ? -1 : 0), options.length - 1)
  useLayoutEffect(() => {
    if (restore.current === null) return
    input.current?.setSelectionRange(restore.current, restore.current)
    restore.current = null
  })
  function suggest(el: HTMLInputElement) {
    highlight(undefined)
    show(
      el.selectionStart === el.selectionEnd ? { text: el.value, caret: el.selectionStart ?? 0 } : undefined,
    )
  }
  function pick(i: number) {
    if (!menu) return
    const option = menu.options[i]
    const next = complete(value, menu, option)
    restore.current = next.caret
    highlight(undefined)
    show(menu.mode === 'values' ? undefined : next)
    change(next.text)
    if (option.choice) apply(option.choice)
    input.current?.focus()
  }
  return (
    <div className="ws-input">
      <SearchField
        icon={<TwoToneIcon {...workspaceGlyphs.search} size={16} />}
        ref={input}
        autoFocus
        data-find-in-view
        maxLength={512}
        autoComplete="off"
        spellCheck={false}
        label="Search workspace"
        placeholder={
          nodeTypes
            ? 'Search Knowledge or type : for operators'
            : 'Search by title or ID · @ filters · : operators'
        }
        value={value}
        aria-invalid={(invalid && !menu) || undefined}
        aria-controls={menu ? id : undefined}
        aria-activedescendant={index >= 0 ? id + index : undefined}
        aria-autocomplete="list"
        onBlur={() => show(undefined)}
        onClick={(e) => suggest(e.currentTarget)}
        onCompositionStart={() => show(undefined)}
        onCompositionEnd={(e) => suggest(e.currentTarget)}
        onChange={(e) => {
          change(e.target.value)
          if (!(e.nativeEvent as InputEvent).isComposing) suggest(e.currentTarget)
        }}
        onKeyUp={(e) => {
          if (!e.nativeEvent.isComposing && ['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key))
            suggest(e.currentTarget)
        }}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing || e.altKey || e.metaKey || e.ctrlKey || e.shiftKey) return
          if (e.key === 'Escape') {
            e.preventDefault()
            if (menu) show(undefined)
            else if (value) change('')
            else input.current?.blur()
          } else if (menu && e.key === 'Tab') {
            e.preventDefault()
            pick(Math.max(0, index))
          } else if (e.key === 'Enter') {
            e.preventDefault()
            if (e.repeat) return
            if (index >= 0) pick(index)
            else {
              show(undefined)
              submit()
            }
          } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault()
            const direction = e.key === 'ArrowDown' ? 1 : -1
            if (menu)
              highlight(
                index < 0 && direction < 0
                  ? options.length - 1
                  : (index + direction + options.length) % options.length,
              )
            else move(direction)
          }
        }}
      />
      {menu && (
        <div className="ds-popover vx-writing-layer ws-choices" onMouseDown={(e) => e.preventDefault()}>
          <MentionPicker
            id={id}
            label={menu.title}
            active={index}
            choose={highlight}
            items={options.map((option, i) => {
              return {
                label: option.label,
                hint: option.hint,
                icon: <TwoToneIcon {...icons[option.icon]} size={16} />,
                run: () => pick(i),
              }
            })}
          />
        </div>
      )}
    </div>
  )
}
